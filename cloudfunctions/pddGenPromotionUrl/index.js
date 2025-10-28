// 云函数入口文件
const cloud = require('wx-server-sdk');
const https = require('https');
const querystring = require('querystring');
const crypto = require('crypto');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const GATEWAY_URL = 'https://gw-api.pinduoduo.com/api/router';

function md5Upper(s) {
  return crypto.createHash('md5').update(s, 'utf8').digest('hex').toUpperCase();
}

function generateSign(params, clientSecret) {
  const keys = Object.keys(params).sort();
  let str = clientSecret;
  for (const k of keys) {
    const v = params[k];
    if (k === 'sign' || v === undefined || v === null) continue;
    let val = v;
    if (typeof v === 'object') {
      val = JSON.stringify(v);
    }
    str += `${k}${val}`;
  }
  str += clientSecret;
  return md5Upper(str);
}

function callPdd(method, biz, clientId, clientSecret) {
  const pub = {
    type: method,
    data_type: 'JSON',
    timestamp: Math.floor(Date.now() / 1000),
    client_id: clientId,
  };
  // 过滤 undefined/null，避免签名与实际报文不一致
  const all = { ...pub, ...biz };
  const signedAll = Object.fromEntries(Object.entries(all).filter(([_, v]) => v !== undefined && v !== null));
  signedAll.sign = generateSign(signedAll, clientSecret);
  const postData = querystring.stringify(signedAll);

  // 打印完整请求报文（包含签名），用于联调排查
  console.log('[pddGenPromotionUrl] request payload', {
    params: signedAll,
    body_preview: postData.length > 2048 ? (postData.slice(0, 2048) + '...') : postData,
  });

  return new Promise((resolve) => {
    const req = https.request(GATEWAY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'Content-Length': Buffer.byteLength(postData)
      }
    }, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        let parsed;
        try {
          parsed = JSON.parse(body);
        } catch (e) {
          parsed = { error: 'JSON parse error', raw: body };
        }
        // 同步回传请求参数与报文预览，便于前端日志查看
        resolve({ response: parsed, raw_text: body, request_params: signedAll, body_preview: postData.length > 2048 ? (postData.slice(0, 2048) + '...') : postData });
      });
    });
    req.on('error', (e) => resolve({ response: { error: e.message }, raw_text: '', request_params: signedAll, body_preview: postData.length > 2048 ? (postData.slice(0, 2048) + '...') : postData }));
    // 为了配合小程序端3秒限制，在云函数内将HTTP调用超时设置为 ~2.5s，方便我们捕获并进行10分钟重试
    req.setTimeout(2500, () => { req.destroy(new Error('timeout')); });
    req.write(postData);
    req.end();
  });
}

function todayKey(ts = Date.now()) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function readTodayGoodsSigns() {
  const date_key = todayKey();
  const set = new Set();
  try {
    const r = await db.collection('pdd_goods_cache').where({ date_key }).get();
    const docs = r.data || [];
    for (const doc of docs) {
      const items = Array.isArray(doc.items) ? doc.items : [];
      for (const it of items) { if (it && it.goods_sign) set.add(it.goods_sign); }
    }
  } catch (e) {
    console.warn('[pddGenPromotionUrl] readTodayGoodsSigns failed', e);
  }
  return Array.from(set);
}

async function upsertPromo(goods_sign, pid, promo) {
  const docId = goods_sign;
  try {
    await db.collection('pdd_promo_cache').doc(docId).set({
      data: {
        goods_sign,
        pid,
        updated_at: Date.now(),
        status: promo.code === 200 ? 'ok' : 'error',
        we_app_info: promo.we_app_info || null,
        weixin_short_link: promo.weixin_short_link || null,
        schema_url: promo.schema_url || null,
        error: promo.code !== 200 ? (promo.message || promo.error_code || 'unknown') : null,
      }
    });
  } catch (e) {
    console.warn('[pddGenPromotionUrl] upsert promo failed', goods_sign, e);
  }
}
// 简单的重试队列：超时则10分钟后重试，最多3次
async function enqueueRetry(type, payload, attempt = 1, delayMinutes = 10) {
  try {
    await db.collection('pdd_retry_queue').add({
      data: {
        type,
        payload,
        attempt,
        next_run_ts: Date.now() + delayMinutes * 60 * 1000,
        created_at: Date.now(),
        updated_at: Date.now(),
      }
    });
  } catch (e) {
    console.warn('[pddGenPromotionUrl] enqueueRetry failed', type, e);
  }
}

async function runRetryTask(doc, CLIENT_ID, CLIENT_SECRET, PID) {
  const type = doc.type;
  const payload = doc.payload || {};
  if (type === 'generate_promo') {
    const goods_signs = Array.isArray(payload.goods_signs) ? payload.goods_signs.filter(Boolean).slice(0, 50) : [];
    if (!goods_signs.length) return;
    const biz = {
      p_id: PID,
      goods_sign_list: JSON.stringify(goods_signs),
      generate_we_app: 1,
      generate_short_url: 1,
      generate_schema_url: 0,
      generate_app: 0,
      generate_authority_url: 0,
    };
    const { response: resp } = await callPdd('pdd.ddk.goods.promotion.url.generate', biz, CLIENT_ID, CLIENT_SECRET);
    if (resp && resp.error && String(resp.error).includes('timeout')) {
      throw new Error('timeout');
    }
    if (resp && resp.error_response) {
      // 非超时错误不重试：直接抛出以停止该任务
      throw new Error(String(resp.error_response.error_msg || 'error_response'));
    }
    const data = resp.goods_promotion_url_generate_response || resp;
    const list = (data && (Array.isArray(data.goods_promotion_url_list) ? data.goods_promotion_url_list : (Array.isArray(data.url_list) ? data.url_list : []))) || [];
    for (let i = 0; i < goods_signs.length; i++) {
      const entry = list[i] || {};
      const gs = entry.goods_sign || goods_signs[i];
      const we_app_info = entry.we_app_info || null;
      const weixin_short_link = entry.weixin_short_link || null;
      const schema_url = entry.schema_url || entry.app_h5_url || entry.we_app_web_view_url || entry.mobile_url || entry.url || null;
      await upsertPromo(gs, PID, { code: 200, we_app_info, weixin_short_link, schema_url });
    }
    console.log('[pddGenPromotionUrl] retry task succeed', { type, count: goods_signs.length });
    return;
  } else if (type === 'read_and_generate') {
    // 重新读取并生成第一批或第二批（依据当前上海时区小时）
    const now = new Date();
    const SH_HOUR = (now.getUTCHours() + 8) % 24;
    const allSigns = await readTodayGoodsSigns();
    const uniq = Array.from(new Set(allSigns));
    let selectedSigns = [];
    if (SH_HOUR === 18) selectedSigns = uniq.slice(0, 50);
    else if (SH_HOUR === 19) selectedSigns = uniq.slice(50, 100);
    else selectedSigns = uniq.slice(0, 50);
    if (!selectedSigns.length) return;
    const biz = {
      p_id: PID,
      goods_sign_list: JSON.stringify(selectedSigns),
      generate_we_app: 1,
      generate_short_url: 1,
      generate_schema_url: 0,
      generate_app: 0,
      generate_authority_url: 0,
    };
    const { response: resp } = await callPdd('pdd.ddk.goods.promotion.url.generate', biz, CLIENT_ID, CLIENT_SECRET);
    if (resp && resp.error && String(resp.error).includes('timeout')) {
      throw new Error('timeout');
    }
    if (resp && resp.error_response) {
      throw new Error(String(resp.error_response.error_msg || 'error_response'));
    }
    const data = resp.goods_promotion_url_generate_response || resp;
    const list = (data && (Array.isArray(data.goods_promotion_url_list) ? data.goods_promotion_url_list : (Array.isArray(data.url_list) ? data.url_list : []))) || [];
    for (let i = 0; i < selectedSigns.length; i++) {
      const entry = list[i] || {};
      const gs = entry.goods_sign || selectedSigns[i];
      const we_app_info = entry.we_app_info || null;
      const weixin_short_link = entry.weixin_short_link || null;
      const schema_url = entry.schema_url || entry.app_h5_url || entry.we_app_web_view_url || entry.mobile_url || entry.url || null;
      await upsertPromo(gs, PID, { code: 200, we_app_info, weixin_short_link, schema_url });
    }
    console.log('[pddGenPromotionUrl] retry task succeed', { type, count: selectedSigns.length });
    return;
  }
}

async function processRetryQueue(CLIENT_ID, CLIENT_SECRET, PID) {
  try {
    const nowTs = Date.now();
    const r = await db.collection('pdd_retry_queue').where({ next_run_ts: db.command.lte(nowTs), stopped: db.command.neq(true) }).limit(20).get();
    const docs = r.data || [];
    for (const doc of docs) {
      try {
        await runRetryTask(doc, CLIENT_ID, CLIENT_SECRET, PID);
        await db.collection('pdd_retry_queue').doc(doc._id).remove();
      } catch (e) {
        const attempt = (doc.attempt || 1) + 1;
        if (String(e.message || e).includes('timeout') && attempt <= 3) {
          await db.collection('pdd_retry_queue').doc(doc._id).update({
            data: { attempt, next_run_ts: nowTs + 10 * 60 * 1000, updated_at: nowTs }
          });
        } else {
          await db.collection('pdd_retry_queue').doc(doc._id).update({
            data: { stopped: true, last_error: String(e.message || e), updated_at: nowTs }
          });
        }
      }
    }
  } catch (e) {
    console.warn('[pddGenPromotionUrl] processRetryQueue failed', e);
  }
}

exports.main = async (event, context) => {
  const env = process.env || {};
  const CLIENT_ID = env.PDD_CLIENT_ID;
  const CLIENT_SECRET = env.PDD_CLIENT_SECRET;
  const PID = env.PDD_PID;
  // 先处理到期的重试任务（包含10分钟间隔的重试触发器）
  await processRetryQueue(CLIENT_ID, CLIENT_SECRET, PID);

  const hasClientId = !!CLIENT_ID;
  const hasClientSecret = !!CLIENT_SECRET;
  const hasPid = !!PID;
  const single_goods_sign = (event.goods_sign || '').trim();
  const goods_signs_input = Array.isArray(event.goods_signs) ? event.goods_signs.filter(Boolean) : null;
  const search_id = event.search_id || '';
  // 平台模式：不传 custom_parameters，避免用户被授权备案为推手
  // const CUSTOM_PARAMETERS = (env.PDD_CUSTOM_PARAMETERS || '').trim(); // 禁用：无条件不传

  // 上海时区小时与是否为定时触发
  const now = new Date();
  const SH_HOUR = (now.getUTCHours() + 8) % 24;
  const IS_TIMER = !event || Object.keys(event).length === 0 || event.__timer === true;

  console.log('[pddGenPromotionUrl] env', {
    hasClientId,
    hasClientSecret,
    hasPid,
    pid_last4: PID ? String(PID).slice(-4) : null,
    // includeCustomParameters: !!CUSTOM_PARAMETERS,
    // customParametersPreview: CUSTOM_PARAMETERS ? (CUSTOM_PARAMETERS.length > 120 ? (CUSTOM_PARAMETERS.slice(0, 120) + '...') : CUSTOM_PARAMETERS) : null,
  });

  if (!CLIENT_ID || !CLIENT_SECRET || !PID) {
    return { code: 400, message: 'PDD secrets not configured in cloud env' };
  }

  // 若为定时触发且当前不在18/19点，则仅处理重试队列后直接返回，避免每10分钟触发器进行常规转链
  if (IS_TIMER && SH_HOUR !== 18 && SH_HOUR !== 19 && !goods_signs_input && !single_goods_sign) {
    console.log('[pddGenPromotionUrl] skip normal generation on retry tick', { sh_hour: SH_HOUR });
    return { code: 200, message: 'retry tick processed' };
  }

  // 组装批量待转链的 goods_sign 列表
  let selectedSigns = [];
  if (goods_signs_input && goods_signs_input.length) {
    selectedSigns = goods_signs_input.slice(0, 50);
    console.log('[pddGenPromotionUrl] manual batch select', { count: selectedSigns.length });
  } else if (single_goods_sign) {
    selectedSigns = [single_goods_sign];
    console.log('[pddGenPromotionUrl] single select');
  } else {
    // 读取今日商品，设置2秒保护超时，便于进行10分钟重试
    let allSigns;
    try {
      allSigns = await Promise.race([
        readTodayGoodsSigns(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout_read_today_signs')), 2000))
      ]);
    } catch (e) {
      if (String(e.message || e).includes('timeout')) {
        await enqueueRetry('read_and_generate', { reason: 'read_today_signs_timeout' });
        return { code: 202, message: 'readTodayGoodsSigns timeout, scheduled retry in 10min' };
      }
      throw e;
    }
    const uniq = Array.from(new Set(allSigns));
    if (SH_HOUR === 18) selectedSigns = uniq.slice(0, 50);
    else if (SH_HOUR === 19) selectedSigns = uniq.slice(50, 100);
    else selectedSigns = uniq.slice(0, 50);
    console.log('[pddGenPromotionUrl] timer batch select', { sh_hour: SH_HOUR, size: selectedSigns.length });
  }

  if (!selectedSigns.length) {
    return { code: 400, message: 'missing goods_sign' };
  }

  const biz = {
    p_id: PID,
    // 仅使用 goods_sign_list（官方已下线 goods_id）
    goods_sign_list: JSON.stringify(selectedSigns),
    search_id: search_id || undefined,
    // 布尔开关使用 1/0，避免布尔解析差异导致签名不一致
    generate_we_app: 1,
    generate_short_url: 1,
    generate_schema_url: 0,
    generate_app: 0,
    // 强制关闭生成备案链接
    generate_authority_url: 0,
  };
  // 不追加 custom_parameters（平台模式）
  // if (CUSTOM_PARAMETERS) {
  //   biz.custom_parameters = CUSTOM_PARAMETERS;
  // }

  console.log('[pddGenPromotionUrl] request', { method: 'pdd.ddk.goods.promotion.url.generate', biz });
  // 记录用于签名的键集合与签名值（不包含密钥本身）
  const pubPreview = { type: 'pdd.ddk.goods.promotion.url.generate', data_type: 'JSON', timestamp: Math.floor(Date.now() / 1000), client_id: CLIENT_ID };
  const previewAll = { ...pubPreview, ...biz };
  const previewKeys = Object.keys(previewAll).sort();
  const previewSign = generateSign(previewAll, CLIENT_SECRET);
  console.log('[pddGenPromotionUrl] sign preview', { keys: previewKeys, sign: previewSign });

  const { response: resp, request_params: reqParams, body_preview: bodyPreview, raw_text: rawText } = await callPdd('pdd.ddk.goods.promotion.url.generate', biz, CLIENT_ID, CLIENT_SECRET);
  console.log('[pddGenPromotionUrl] pdd raw response', resp);
  console.log('[pddGenPromotionUrl] pdd raw text', rawText);
  console.log('[pddGenPromotionUrl] echo request_params', reqParams);
  if (resp.error) {
    console.warn('[pddGenPromotionUrl] network error', resp.error);
    if (String(resp.error).includes('timeout')) {
      await enqueueRetry('generate_promo', { goods_signs: selectedSigns });
      return { code: 202, message: 'pdd call timeout, scheduled retry in 10min', scheduled_count: selectedSigns.length };
    }
    return { code: 502, message: resp.error, raw_response: resp, raw_text: rawText, request_params: reqParams, request_body_preview: bodyPreview };
  }
  if (resp.error_response) {
    console.warn('[pddGenPromotionUrl] error_response', resp.error_response);
    return {
      code: 502,
      message: resp.error_response.error_msg || 'error_response',
      error_code: resp.error_response.error_code,
      raw_response: resp,
      raw_text: rawText,
      request_params: reqParams,
      request_body_preview: bodyPreview,
    };
  }

  const data = resp.goods_promotion_url_generate_response || resp;
  const list = (data && (Array.isArray(data.goods_promotion_url_list) ? data.goods_promotion_url_list : (Array.isArray(data.url_list) ? data.url_list : []))) || [];

  // Single-call compatibility: when input is single goods_sign, return first item as before
  if (!goods_signs_input && single_goods_sign) {
    const first = Array.isArray(list) && list.length ? list[0] : {};
    const we_app_info = first.we_app_info || null;
    const weixin_short_link = first.weixin_short_link || null;
    const schema_url = first.schema_url || first.app_h5_url || first.we_app_web_view_url || first.mobile_url || first.url || null;
    console.log('[pddGenPromotionUrl] result (single)', { has_we_app_info: !!we_app_info, has_weixin_short_link: !!weixin_short_link, has_schema_or_h5: !!schema_url });
    return { code: 200, we_app_info, weixin_short_link, schema_url, raw_response: resp, raw_text: rawText, request_params: reqParams, request_body_preview: bodyPreview };
  }

  // Batch mode: map response list to selectedSigns order and upsert
  const results = [];
  for (let i = 0; i < selectedSigns.length; i++) {
    const entry = list[i] || {};
    const gs = entry.goods_sign || selectedSigns[i];
    const we_app_info = entry.we_app_info || null;
    const weixin_short_link = entry.weixin_short_link || null;
    const schema_url = entry.schema_url || entry.app_h5_url || entry.we_app_web_view_url || entry.mobile_url || entry.url || null;
    results.push({ goods_sign: gs, we_app_info, weixin_short_link, schema_url });
  }

  // Upsert promos when timer mode or explicitly requested
  const shouldUpsert = IS_TIMER || event.upsert !== false;
  if (shouldUpsert) {
    for (const r of results) {
      await upsertPromo(r.goods_sign, PID, { code: 200, we_app_info: r.we_app_info, weixin_short_link: r.weixin_short_link, schema_url: r.schema_url });
    }
  }

  console.log('[pddGenPromotionUrl] result (batch)', { count: results.length, upserted: shouldUpsert });
  return {
    code: 200,
    batch: { is_timer: IS_TIMER, sh_hour: SH_HOUR },
    count: results.length,
    results,
    raw_response: resp,
    raw_text: rawText,
    request_params: reqParams,
    request_body_preview: bodyPreview,
  };
};