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
  // 为了精简日志，这里移除请求报文的长日志输出
  // console.log('[pddGenPromotionUrl] request payload', {
  //   params: signedAll,
  //   body_preview: postData.length > 2048 ? (postData.slice(0, 2048) + '...') : postData,
  // });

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

// 新增：昨天的 date_key
function yesterdayKey(ts = Date.now()) {
  const oneDayMs = 24 * 60 * 60 * 1000;
  return todayKey(ts - oneDayMs);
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

// 新增：读取昨天的 goods_sign
async function readYesterdayGoodsSigns() {
  const date_key = yesterdayKey();
  const set = new Set();
  try {
    const r = await db.collection('pdd_goods_cache').where({ date_key }).get();
    const docs = r.data || [];
    for (const doc of docs) {
      const items = Array.isArray(doc.items) ? doc.items : [];
      for (const it of items) { if (it && it.goods_sign) set.add(it.goods_sign); }
    }
  } catch (e) {
    console.warn('[pddGenPromotionUrl] readYesterdayGoodsSigns failed', e);
  }
  return Array.from(set);
}

// 新增：按最近更新读取历史 goods_sign（最多取若干文档聚合）
async function readRecentGoodsSigns(maxDocs = 3) {
  const set = new Set();
  try {
    let r;
    try {
      r = await db.collection('pdd_goods_cache').orderBy('updated_at', 'desc').limit(Math.max(1, maxDocs)).get();
    } catch (e) {
      // 若 updated_at 不存在，则按 date_key 倒序
      r = await db.collection('pdd_goods_cache').orderBy('date_key', 'desc').limit(Math.max(1, maxDocs)).get();
    }
    const docs = (r && r.data) || [];
    for (const doc of docs) {
      const items = Array.isArray(doc.items) ? doc.items : [];
      for (const it of items) { if (it && it.goods_sign) set.add(it.goods_sign); }
    }
  } catch (e) {
    console.warn('[pddGenPromotionUrl] readRecentGoodsSigns failed', e);
  }
  return Array.from(set);
}

// 新增：候选 goods_sign（今日为空则回退昨天；仍为空则取最近更新的历史）
async function readCandidateGoodsSigns() {
  const today = await readTodayGoodsSigns();
  if (Array.isArray(today) && today.length) return today;
  const yesterday = await readYesterdayGoodsSigns();
  if (Array.isArray(yesterday) && yesterday.length) return yesterday;
  const recent = await readRecentGoodsSigns(3);
  return Array.isArray(recent) ? recent : [];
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
        we_app_web_view_url: promo.we_app_web_view_url || null,
        error: promo.code !== 200 ? (promo.message || promo.error_code || 'unknown') : null,
      }
    });
  } catch (e) {
    console.warn('[pddGenPromotionUrl] upsert promo failed', goods_sign, e);
  }
}
// 简单的重试队列：超时则5秒后重试，最多5次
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
    const goods_signs = Array.isArray(payload.goods_signs) ? payload.goods_signs.filter(Boolean).slice(0, 20) : [];
    if (!goods_signs.length) return;
    const biz = {
      p_id: PID,
      goods_sign_list: JSON.stringify(goods_signs),
      generate_we_app: true,
      generate_short_url: true,
      generate_schema_url: false,
      generate_app: false,
      generate_authority_url: false,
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
    const promos = [];
    for (let i = 0; i < goods_signs.length; i++) {
      const entry = list[i] || {};
      const gs = entry.goods_sign || goods_signs[i];
      const we_app_info = entry.we_app_info || null;
      const weixin_short_link = entry.weixin_short_link || null;
      const schema_url = entry.schema_url || entry.app_h5_url || entry.we_app_web_view_url || entry.mobile_url || entry.url || null;
      const we_app_web_view_url = entry.we_app_web_view_url || null;
      promos.push({ goods_sign: gs, pid: PID, promo: { code: 200, we_app_info, weixin_short_link, schema_url, we_app_web_view_url } });
    }
    await enqueueRetry('upsert_promos', { promos }, 1, 1);
    // 精简重试任务成功日志
    // console.log('[pddGenPromotionUrl] retry task succeed (enqueued upsert)', { type, count: goods_signs.length });
    return;
  } else if (type === 'read_and_generate') {
    // 重新读取并按半小时桶轮转选择20个（加入回退：昨天/历史）
    const now = new Date();
    const allSigns = await readCandidateGoodsSigns();
    const uniq = Array.from(new Set(allSigns));
    let selectedSigns = [];
    const windowSize = 20;
    const total = uniq.length;
    if (total <= windowSize) {
      selectedSigns = uniq.slice(0, windowSize);
    } else {
      const bucketIndex = Math.floor((((now.getUTCHours() + 8) % 24) * 60 + now.getUTCMinutes()) / 30);
      const offset = (bucketIndex * windowSize) % total;
      const end = offset + windowSize;
      if (end <= total) {
        selectedSigns = uniq.slice(offset, end);
      } else {
        selectedSigns = uniq.slice(offset).concat(uniq.slice(0, end - total));
      }
    }
    if (!selectedSigns.length) return;
    const biz = {
      p_id: PID,
      goods_sign_list: JSON.stringify(selectedSigns),
      generate_we_app: true,
      generate_short_url: true,
      generate_schema_url: false,
      generate_app: false,
      generate_authority_url: false,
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
    const promos = [];
    for (let i = 0; i < selectedSigns.length; i++) {
      const entry = list[i] || {};
      const gs = entry.goods_sign || selectedSigns[i];
      const we_app_info = entry.we_app_info || null;
      const weixin_short_link = entry.weixin_short_link || null;
      const schema_url = entry.schema_url || entry.app_h5_url || entry.we_app_web_view_url || entry.mobile_url || entry.url || null;
      const we_app_web_view_url = entry.we_app_web_view_url || null;
      promos.push({ goods_sign: gs, pid: PID, promo: { code: 200, we_app_info, weixin_short_link, schema_url, we_app_web_view_url } });
    }
    await enqueueRetry('upsert_promos', { promos }, 1, 1);
    // 精简重试任务成功日志
    // console.log('[pddGenPromotionUrl] retry task succeed (enqueued upsert)', { type, count: selectedSigns.length });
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
        if (String(e.message || e).includes('timeout') && attempt <= 5) {
          await db.collection('pdd_retry_queue').doc(doc._id).update({
            data: { attempt, next_run_ts: nowTs + 5 * 1000, updated_at: nowTs }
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
  const ev = event || {};
  const defer_upsert = true; // 默认异步落库，无需传参
  const force_direct_upsert = ev.upsert === true;
  // 平台模式：不传 custom_parameters，避免用户被授权备案为推手
  // const CUSTOM_PARAMETERS = (env.PDD_CUSTOM_PARAMETERS || '').trim(); // 禁用：无条件不传

  // 上海时区小时与是否为定时触发
  const now = new Date();
  const SH_HOUR = (now.getUTCHours() + 8) % 24;
  const IS_TIMER = !event || Object.keys(event).length === 0 || event.__timer === true;
  const SEC = now.getUTCSeconds();

  // 精简环境日志，避免不必要的开销
  // console.log('[pddGenPromotionUrl] env', {
  //   hasClientId,
  //   hasClientSecret,
  //   hasPid,
  //   pid_last4: PID ? String(PID).slice(-4) : null,
  // });

  if (!CLIENT_ID || !CLIENT_SECRET || !PID) {
    return { code: 400, message: 'PDD secrets not configured in cloud env' };
  }

  // 若为定时触发且为“10分钟重试tick（秒=0）”，且无手动输入，则仅处理重试队列后直接返回，避免该tick进行常规转链
  if (IS_TIMER && SEC === 0 && !goods_signs_input && !single_goods_sign) {
    // 精简定时跳过日志
    // console.log('[pddGenPromotionUrl] skip normal generation on retry tick', { sec: SEC });
    return { code: 200, message: 'retry tick processed' };
  }

  // 组装批量待转链的 goods_sign 列表
  let selectedSigns = [];
  if (goods_signs_input && goods_signs_input.length) {
    selectedSigns = goods_signs_input.slice(0, 20);
    // 精简批量选择日志
    // console.log('[pddGenPromotionUrl] manual batch select', { count: selectedSigns.length });
  } else if (single_goods_sign) {
    selectedSigns = [single_goods_sign];
    // 精单条选择日志
    // console.log('[pddGenPromotionUrl] single select');
  } else {
    // 读取候选商品（今日为空则回退昨天/历史），设置2秒保护超时，便于进行10分钟重试
    let allSigns;
    try {
      allSigns = await Promise.race([
        readCandidateGoodsSigns(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout_read_candidate_signs')), 2000))
      ]);
    } catch (e) {
      if (String(e.message || e).includes('timeout')) {
        await enqueueRetry('read_and_generate', { reason: 'read_candidate_signs_timeout' }, 1, 0.0833);
        return { code: 202, message: 'readCandidateGoodsSigns timeout, scheduled retry in 5s' };
      }
      throw e;
    }
    const uniq = Array.from(new Set(allSigns));
    // 半小时桶轮转：每次取20个窗口，offset按当天分钟/30计算并取模
    const bucketIndex = Math.floor((((now.getUTCHours() + 8) % 24) * 60 + now.getUTCMinutes()) / 30);
    const windowSize = 20;
    const total = uniq.length;
    if (total <= windowSize) {
      selectedSigns = uniq.slice(0, windowSize);
    } else {
      const offset = (bucketIndex * windowSize) % total;
      const end = offset + windowSize;
      if (end <= total) {
        selectedSigns = uniq.slice(offset, end);
      } else {
        selectedSigns = uniq.slice(offset).concat(uniq.slice(0, end - total));
      }
    }
    // 精简定时批量选择日志
    // console.log('[pddGenPromotionUrl] timer batch select (30min)', { size: selectedSigns.length });
  }

  if (!selectedSigns.length) {
    return { code: 400, message: 'missing goods_sign' };
  }

  const biz = {
    p_id: PID,
    // 仅使用 goods_sign_list（官方已下线 goods_id）
    goods_sign_list: JSON.stringify(selectedSigns),
    search_id: search_id || undefined,
    // 改用布尔 true/false，满足微信端实测要求
    generate_we_app: true,
    generate_short_url: true,
    generate_schema_url: false,
    generate_app: false,
    // 强制关闭生成备案链接
    generate_authority_url: false,
  };
  // 不追加 custom_parameters（平台模式）
  // if (CUSTOM_PARAMETERS) {
  //   biz.custom_parameters = CUSTOM_PARAMETERS;
  // }

  // 精简请求与签名预览日志
  // console.log('[pddGenPromotionUrl] request', { method: 'pdd.ddk.goods.promotion.url.generate', biz });
  // const pubPreview = { type: 'pdd.ddk.goods.promotion.url.generate', data_type: 'JSON', timestamp: Math.floor(Date.now() / 1000), client_id: CLIENT_ID };
  // const previewAll = { ...pubPreview, ...biz };
  // const previewKeys = Object.keys(previewAll).sort();
  // const previewSign = generateSign(previewAll, CLIENT_SECRET);
  // console.log('[pddGenPromotionUrl] sign preview', { keys: previewKeys, sign: previewSign });

  const { response: resp, request_params: reqParams, body_preview: bodyPreview, raw_text: rawText } = await callPdd('pdd.ddk.goods.promotion.url.generate', biz, CLIENT_ID, CLIENT_SECRET);
  // 精简响应与请求镜像日志
  // console.log('[pddGenPromotionUrl] pdd raw response', resp);
  // console.log('[pddGenPromotionUrl] pdd raw text', rawText);
  // console.log('[pddGenPromotionUrl] echo request_params', reqParams);
  if (resp.error) {
    console.warn('[pddGenPromotionUrl] network error', resp.error);
    if (String(resp.error).includes('timeout')) {
      await enqueueRetry('generate_promo', { goods_signs: selectedSigns }, 1, 0.0833);
      return { code: 202, message: 'pdd call timeout, scheduled retry in 5s', scheduled_count: selectedSigns.length };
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
    const we_app_web_view_url = first.we_app_web_view_url || null;
    if (force_direct_upsert) {
      await upsertPromo(single_goods_sign, PID, { code: 200, we_app_info, weixin_short_link, schema_url, we_app_web_view_url });
    } else if (IS_TIMER || defer_upsert) {
      await enqueueRetry('upsert_promos', { promos: [{ goods_sign: single_goods_sign, pid: PID, promo: { code: 200, we_app_info, weixin_short_link, schema_url, we_app_web_view_url } }] }, 1, 1);
    }
    // 精简单条结果日志
    // console.log('[pddGenPromotionUrl] result (single)', { has_we_app_info: !!we_app_info, has_weixin_short_link: !!weixin_short_link, has_schema_or_h5: !!schema_url, has_we_app_web_view_url: !!we_app_web_view_url });
    return { code: 200, we_app_info, weixin_short_link, schema_url, we_app_web_view_url, raw_response: resp, raw_text: rawText, request_params: reqParams, request_body_preview: bodyPreview };
  }

  // Batch mode: map response list to selectedSigns order and upsert
  const results = [];
  for (let i = 0; i < selectedSigns.length; i++) {
    const entry = list[i] || {};
    const gs = entry.goods_sign || selectedSigns[i];
    const we_app_info = entry.we_app_info || null;
    const weixin_short_link = entry.weixin_short_link || null;
    const schema_url = entry.schema_url || entry.app_h5_url || entry.we_app_web_view_url || entry.mobile_url || entry.url || null;
    const we_app_web_view_url = entry.we_app_web_view_url || null;
    results.push({ goods_sign: gs, we_app_info, weixin_short_link, schema_url, we_app_web_view_url });
  }

  // Upsert promos: 默认异步入队，明确 upsert=true 才直写
  let upserted = false;
  if (force_direct_upsert) {
    for (const r of results) {
      await upsertPromo(r.goods_sign, PID, { code: 200, we_app_info: r.we_app_info, weixin_short_link: r.weixin_short_link, schema_url: r.schema_url, we_app_web_view_url: r.we_app_web_view_url });
    }
    upserted = true;
  } else if (IS_TIMER || defer_upsert) {
    await enqueueRetry('upsert_promos', { promos: results.map(r => ({ goods_sign: r.goods_sign, pid: PID, promo: { code: 200, we_app_info: r.we_app_info, weixin_short_link: r.weixin_short_link, schema_url: r.schema_url, we_app_web_view_url: r.we_app_web_view_url } })) }, 1, 1);
    upserted = true; // 已入队
  }

  return { code: 200, upserted, count: results.length, raw_response: resp, raw_text: rawText, request_params: reqParams, request_body_preview: bodyPreview };

  // ... existing code ...
};