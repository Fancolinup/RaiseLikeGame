// 云函数入口文件
const cloud = require('wx-server-sdk');
const https = require('https');
const querystring = require('querystring');
const crypto = require('crypto');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV }); // 使用当前云环境

const db = cloud.database();
const _ = db.command;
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
    if (typeof val === 'object') {
      val = JSON.stringify(val);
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
  const all = { ...pub, ...biz };
  const signedAll = Object.fromEntries(Object.entries(all).filter(([_, v]) => v !== undefined && v !== null));
  signedAll.sign = generateSign(signedAll, clientSecret);
  const postData = querystring.stringify(signedAll);

  console.log('[pddDailyCacheBuild] request payload', { method, params: signedAll });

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
        try {
          resolve(JSON.parse(body));
        } catch (e) {
          resolve({ error: 'JSON parse error', raw: body });
        }
      });
    });
    req.on('error', (e) => resolve({ error: e.message }));
    req.setTimeout(10000, () => { req.destroy(new Error('timeout')); });
    req.write(postData);
    req.end();
  });
}

async function callPddRetry(method, biz, clientId, clientSecret, retries = 1) {
  let last = await callPdd(method, biz, clientId, clientSecret);
  if ((last && (last.error || last.error_response)) && retries > 0) {
    await new Promise(r => setTimeout(r, 250));
    last = await callPdd(method, biz, clientId, clientSecret);
  }
  return last;
}

function simplifyGoodsList(goods) {
  return (Array.isArray(goods) ? goods : []).map(g => ({
    goods_id: g.goods_id,
    goods_sign: g.goods_sign,
    goods_name: g.goods_name || g.goods_desc,
    goods_image_url: g.goods_image_url,
    min_group_price: g.min_group_price,
    min_normal_price: g.min_normal_price,
    sales_tip: g.sales_tip,
    has_coupon: g.has_coupon,
    coupon_discount: g.coupon_discount,
    coupon_start_time: g.coupon_start_time,
    coupon_end_time: g.coupon_end_time,
    unified_tags: g.unified_tags,
  }));
}

async function fetchCatOnce(cat_id, channel_type, limit, clientId, clientSecret, pid, offset = 0) {
  const biz = { pid, cat_id, channel_type, limit, offset };
  console.log('[pddDailyCacheBuild] recommend request', { cat_id, channel_type, limit, offset });
  let resp = await callPddRetry('pdd.ddk.goods.recommend.get', biz, clientId, clientSecret, 1);
  if (resp.error) {
    console.warn('[pddDailyCacheBuild] recommend network error', resp.error);
    return { source: 'error', items: [], search_id: null };
  }
  if (resp.error_response) {
    console.warn('[pddDailyCacheBuild] recommend error_response', resp.error_response);
    const page = Math.floor(offset / limit) + 1;
    const searchBiz = { pid, cat_id, page, page_size: limit, with_goods_sign: true };
    console.log('[pddDailyCacheBuild] fallback search (error_response)', { cat_id, page, page_size: limit });
    const searchResp = await callPddRetry('pdd.ddk.goods.search', searchBiz, clientId, clientSecret, 1);
    if (searchResp.error || searchResp.error_response) {
      console.warn('[pddDailyCacheBuild] search failed', searchResp.error || (searchResp.error_response && searchResp.error_response.error_msg));
      return { source: 'error', items: [], search_id: null };
    }
    const searchData = searchResp.goods_search_response || searchResp;
    const goods = (searchData && (searchData.goods_list || searchData.list || searchData.goods_info_list)) || [];
    const items = simplifyGoodsList(goods);
    const search_id = (searchData && searchData.search_id) || searchResp.search_id || null;
    return { source: 'search', items, search_id };
  }
  const data = resp.goods_basic_detail_response || resp.goods_info_list || resp;
  let goods = Array.isArray(data) ? data : (data && (data.list || data.goods_list || data.goods_info_list) || []);
  if (!goods || goods.length === 0) {
    const page = Math.floor(offset / limit) + 1;
    const searchBiz = { pid, cat_id, page, page_size: limit, with_goods_sign: true };
    console.log('[pddDailyCacheBuild] fallback search (empty)', { cat_id, page, page_size: limit, offset });
    const searchResp = await callPddRetry('pdd.ddk.goods.search', searchBiz, clientId, clientSecret, 1);
    if (searchResp.error || searchResp.error_response) {
      console.warn('[pddDailyCacheBuild] search failed', searchResp.error || (searchResp.error_response && searchResp.error_response.error_msg));
      return { source: 'error', items: [], search_id: null };
    }
    const searchData = searchResp.goods_search_response || searchResp;
    goods = (searchData && (searchData.goods_list || searchData.list || searchData.goods_info_list)) || [];
    const items = simplifyGoodsList(goods);
    const search_id = (searchData && searchData.search_id) || searchResp.search_id || null;
    return { source: 'search', items, search_id };
  }
  let items = simplifyGoodsList(goods);
  // 新增：当推荐结果缺少 goods_sign 时，补打一轮 search 以回填 goods_sign（保持相同分页窗口）
  const missingSignCount = items.reduce((acc, it) => acc + (it.goods_sign ? 0 : 1), 0);
  if (missingSignCount > 0) {
    const page = Math.floor(offset / limit) + 1;
    const searchBiz = { pid, cat_id, page, page_size: limit, with_goods_sign: true };
    console.log('[pddDailyCacheBuild] complement search to fill goods_sign', { cat_id, page, page_size: limit, missingSignCount });
    const searchResp = await callPddRetry('pdd.ddk.goods.search', searchBiz, clientId, clientSecret, 1);
    if (!searchResp.error && !searchResp.error_response) {
      const searchData = searchResp.goods_search_response || searchResp;
      const sgoods = (searchData && (searchData.goods_list || searchData.list || searchData.goods_info_list)) || [];
      const id2sign = new Map((Array.isArray(sgoods) ? sgoods : []).map(g => [g.goods_id, g.goods_sign]));
      items = items.map(it => (it.goods_sign ? it : { ...it, goods_sign: id2sign.get(it.goods_id) || it.goods_sign }));
    } else {
      console.warn('[pddDailyCacheBuild] complement search failed', searchResp.error || (searchResp.error_response && searchResp.error_response.error_msg));
    }
  }
  const search_id = (data && data.search_id) || resp.search_id || null;
  return { source: 'recommend', items, search_id };
}

async function getExistingPromos(goodsSigns) {
  const existingMap = {};
  const chunkSize = 100;
  for (let i = 0; i < goodsSigns.length; i += chunkSize) {
    const chunk = goodsSigns.slice(i, i + chunkSize);
    const res = await db.collection('pdd_promo_cache').where({ goods_sign: _.in(chunk) }).limit(chunkSize).get();
    (res.data || []).forEach(doc => { existingMap[doc.goods_sign] = doc; });
  }
  return existingMap;
}

async function upsertPromo(goods_sign, pid, promo) {
  const docId = goods_sign; // 用 goods_sign 作为文档主键，便于去重
  try {
    await db.collection('pdd_promo_cache').doc(docId).set({
      data: {
        goods_sign,
        pid,
        refreshed_at: Date.now(),
        status: promo.code === 200 ? 'ok' : 'error',
        we_app_info: promo.we_app_info || null,
        weixin_short_link: promo.weixin_short_link || null,
        schema_url: promo.schema_url || null,
        we_app_web_view_url: promo.we_app_web_view_url || null,
        error: promo.code !== 200 ? (promo.message || promo.error_code || 'unknown') : null,
      }
    });
  } catch (e) {
    console.warn('[pddDailyCacheBuild] upsert promo failed', goods_sign, e);
  }
}

async function callGenPromotionUrlWithPlatformTimeoutRetry(data, maxAttempts = 5, delayMs = 5000) {
  let attempt = 1;
  // 保证入参与原始请求一致：每次重试都使用同一 data
  while (true) {
    try {
      const r = await cloud.callFunction({ name: 'pddGenPromotionUrl', data });
      const res = r && r.result ? r.result : null;
      // 平台3s超时有可能作为“成功响应但携带错误JSON”返回
      if (res && typeof res === 'object' && res.statusCode === 433) {
        if (attempt >= maxAttempts) return res;
        await new Promise(s => setTimeout(s, delayMs));
        attempt++;
        continue;
      }
      return res;
    } catch (e) {
      const msg = String((e && e.message) || e || '');
      const isPlatformTimeout = msg.includes('timed out') || msg.includes('3 seconds') || msg.includes('statusCode') && msg.includes('433');
      if (isPlatformTimeout && attempt < maxAttempts) {
        await new Promise(s => setTimeout(s, delayMs));
        attempt++;
        continue;
      }
      throw e;
    }
  }
}
async function generatePromotionsIfNeeded(goodsSigns, pid) {
  const unique = Array.from(new Set(goodsSigns.filter(Boolean)));
  const existing = await getExistingPromos(unique);
  const toGen = unique.filter(gs => !existing[gs] || existing[gs].status !== 'ok');
  console.log('[pddDailyCacheBuild] promo generate needed count', toGen.length);
  const batchSize = 10;
  for (let i = 0; i < toGen.length; i += batchSize) {
    const batch = toGen.slice(i, i + batchSize);
    await Promise.all(batch.map(async (gs) => {
      try {
        const result = await callGenPromotionUrlWithPlatformTimeoutRetry({ goods_sign: gs }, 5, 5000);
        await upsertPromo(gs, pid, result || { code: 500, message: 'no result' });
      } catch (e) {
        console.warn('[pddDailyCacheBuild] promo call failed', gs, e);
        await upsertPromo(gs, pid, { code: 500, message: e.message });
      }
    }));
    // 批间延时，避免限流
    await new Promise(r => setTimeout(r, 600));
  }
}

function todayKey(ts = Date.now()) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function writeGoodsCache(cat_id, channel_type, items, source, search_id) {
  const date_key = todayKey();
  const docId = `${cat_id}_${date_key}`;
  const payload = {
    // NOTE: Do NOT include _id in payload when using doc(docId).set()
    cat_id,
    channel_type,
    date_key,
    fetched_at: Date.now(),
    source,
    search_id: search_id || null,
    count: Array.isArray(items) ? items.length : 0,
    items: Array.isArray(items) ? items : [],
  };
  try {
    await db.collection('pdd_goods_cache').doc(docId).set({ data: payload });
    console.log('[pddDailyCacheBuild] cache written', { cat_id, date_key, count: payload.count, source });
  } catch (e) {
    console.warn('[pddDailyCacheBuild] cache write failed', { cat_id, date_key }, e);
  }
}

async function readLastGoodsCache(cat_id, excludeDateKey) {
  try {
    let q = db.collection('pdd_goods_cache').where({ cat_id });
    if (excludeDateKey) {
      q = db.collection('pdd_goods_cache').where({ cat_id, date_key: _.neq(excludeDateKey) });
    }
    const r = await q.orderBy('fetched_at', 'desc').limit(1).get();
    return (r.data && r.data[0]) || null;
  } catch (e) {
    console.warn('[pddDailyCacheBuild] readLastGoodsCache failed', { cat_id, excludeDateKey }, e);
    return null;
  }
}

async function ensureCollectionsInitialized() {
  // 通过写入占位文档的方式确保集合被创建；失败时忽略
  try {
    await db.collection('pdd_goods_cache').doc('__init__').set({ data: { _init: true, created_at: Date.now() } });
  } catch (_) {}
  try {
    await db.collection('pdd_promo_cache').doc('__init__').set({ data: { _init: true, created_at: Date.now() } });
  } catch (_) {}
}

exports.main = async (event, context) => {
  const env = process.env || {};
  const CLIENT_ID = env.PDD_CLIENT_ID;
  const CLIENT_SECRET = env.PDD_CLIENT_SECRET;
  const PID = env.PDD_PID;
  const START_DATE = env.START_DATE || '';
  const wxctx = cloud.getWXContext ? cloud.getWXContext() : {};
  const IS_TIMER = wxctx && wxctx.SOURCE === 'wx_trigger';

  // 当启用 mock 时，允许缺少 PDD 环境变量并继续执行（不会进行任何外部网络请求）
  if (!CLIENT_ID || !CLIENT_SECRET || !PID) {
    if (!event.mock) {
      console.warn('[pddDailyCacheBuild] missing env secrets');
      return { code: 400, message: 'PDD secrets not configured in cloud env' };
    } else {
      console.warn('[pddDailyCacheBuild] missing env secrets but proceed in mock mode');
    }
  }

  // 若由定时触发器调用，且设置了 START_DATE，则在开始日期之前不执行（满足“今天不要执行，明天是第一天”）
  const currentDay = todayKey();
  if (IS_TIMER && START_DATE && currentDay < START_DATE) {
    console.log('[pddDailyCacheBuild] skipped due to START_DATE', { currentDay, START_DATE });
    return { code: 204, message: 'not started yet', summary: { skipped_due_to_start_date: true, start_date: START_DATE } };
  }

  // 确保缓存集合存在，避免首次调用因集合未创建而 get 失败
  await ensureCollectionsInitialized();

  // 读取配置或使用默认类目（mock 模式下跳过配置读取，直接使用默认或传入）
  let configCats = [];
  if (!event.mock) {
    try {
      const cfgRes = await db.collection('pdd_daily_config').limit(1).get();
      if (cfgRes.data && cfgRes.data.length) {
        const cfg = cfgRes.data[0];
        if (Array.isArray(cfg.cat_ids)) configCats = cfg.cat_ids;
      }
    } catch (e) {
      console.warn('[pddDailyCacheBuild] read config failed', e);
    }
  }
  if (!configCats.length) {
    // 默认类目映射（与前端一致）
    configCats = [14933, 14966, 16072, 15618, 8790, 15083];
  }
  // 可选：从触发参数覆盖
  if (Array.isArray(event.cat_ids) && event.cat_ids.length) {
    configCats = event.cat_ids.map(Number).filter(n => Number.isFinite(n));
  }

  // 批次与偏移：定时触发时自动识别 13 点批次1（offset=0），14 点批次2（offset=50）；手动触发默认批次1，可用 event.batch 指定 1 或 2
  const now = new Date();
  const SH_HOUR = (now.getUTCHours() + 8) % 24; // Asia/Shanghai hour derived from UTC to avoid server timezone differences
  console.log('[pddDailyCacheBuild] timer hour detect', { is_timer: IS_TIMER, local_hour: now.getHours(), utc_hour: now.getUTCHours(), sh_hour: SH_HOUR });
  let BATCH = Number(event.batch);
  if (!(BATCH === 1 || BATCH === 2)) {
    if (IS_TIMER) {
      BATCH = (SH_HOUR === 13) ? 1 : (SH_HOUR === 14) ? 2 : 1;
    } else {
      BATCH = 1;
    }
  }
  const channel_type = Number(event.channel_type || 6);
  const limit = 50; // 单个 cat_id 固定 50 条
  const OFFSET = (BATCH === 2 ? 50 : 0);
  const SKIP_NETWORK = !!event.skip_network;
  const SKIP_PROMO = SKIP_NETWORK ? true : (IS_TIMER && (SH_HOUR === 13 || SH_HOUR === 14)) ? true : !!event.skip_promo;
  const REUSE_LAST = !!event.reuse_last;
  const MOCK = !!event.mock;
  const MOCK_COUNT = Number(event.mock_count || 20);
  const MOCK_PROMO = !!event.mock_promo;
  const summary = { totalCats: configCats.length, ok: 0, error: 0, byCat: {}, flags: { skip_network: SKIP_NETWORK, skip_promo: SKIP_PROMO, force_rebuild: !!event.force_rebuild, reuse_last: REUSE_LAST, mock: MOCK, mock_promo: MOCK_PROMO, batch: BATCH, offset: OFFSET } };
  const allSigns = [];

  for (const cat_id of configCats) {
    // 读取当日已存在文档
    let existing = null;
    try {
      const docId = `${cat_id}_${currentDay}`;
      const r = await db.collection('pdd_goods_cache').doc(docId).get();
      existing = r.data || null;
    } catch (e) {}

    if (MOCK) {
      const items = generateMockItems(cat_id, MOCK_COUNT, limit);
      await writeGoodsCache(cat_id, channel_type, items, 'mock', null);
      summary.byCat[cat_id] = { source: 'mock', count: items.length, batch: BATCH };
      summary.ok += 1;
      items.forEach(it => { if (it.goods_sign) allSigns.push(it.goods_sign); });
      continue;
    }

    // 手动触发且当日已有缓存并未强制重建时，直接复用（定时触发不跳过，以执行批次抓取）
    if (!IS_TIMER && existing && !event.force_rebuild) {
      summary.byCat[cat_id] = { source: 'cache', count: existing.count || (existing.items || []).length, batch: BATCH };
      (existing.items || []).forEach(it => { if (it.goods_sign) allSigns.push(it.goods_sign); });
      continue;
    }

    if (SKIP_NETWORK) {
      // 在跳过网络模式下，若启用 reuse_last 则复制最近一次可用缓存到今日；否则仅记录占位
      if (REUSE_LAST) {
        const last = await readLastGoodsCache(cat_id, currentDay);
        if (last && Array.isArray(last.items) && last.items.length) {
          const items = last.items.slice(0, limit);
          await writeGoodsCache(cat_id, channel_type, items, 'reuse_last', last.search_id);
          summary.byCat[cat_id] = { source: 'reuse_last', count: items.length, batch: BATCH };
          summary.ok += 1;
          items.forEach(it => { if (it.goods_sign) allSigns.push(it.goods_sign); });
        } else {
          summary.byCat[cat_id] = { source: 'skip_network', count: 0, batch: BATCH };
          summary.error += 1;
        }
      } else {
        summary.byCat[cat_id] = { source: 'skip_network', count: 0, batch: BATCH };
      }
      continue;
    }

    const r = await fetchCatOnce(cat_id, channel_type, limit, CLIENT_ID, CLIENT_SECRET, PID, OFFSET);
    if (r.items && r.items.length) {
      let writeItems = r.items;
      let writeSource = r.source;
      // 批次2：合并今天已有的前50条，生成 51-100 数据的总集，去重并最多保留100条
      if (BATCH === 2) {
        const base = (existing && Array.isArray(existing.items)) ? existing.items.slice(0, limit * 2) : [];
        const seen = new Set(base.map(it => it.goods_sign).filter(Boolean));
        const append = [];
        for (const it of r.items) {
          const key = it.goods_sign;
          if (!key) continue;
          if (!seen.has(key)) {
            seen.add(key);
            append.push(it);
          }
        }
        writeItems = base.concat(append).slice(0, limit * 2);
        writeSource = `${r.source}_merged`;
      }

      await writeGoodsCache(cat_id, channel_type, writeItems, writeSource, r.search_id);
      summary.byCat[cat_id] = { source: writeSource, count: writeItems.length, batch: BATCH };
      summary.ok += 1;
      writeItems.forEach(it => { if (it.goods_sign) allSigns.push(it.goods_sign); });
      // 间隔以防限流
      await new Promise(r => setTimeout(r, 300));
    } else {
      await writeGoodsCache(cat_id, channel_type, [], r.source, r.search_id);
      summary.byCat[cat_id] = { source: r.source, count: 0, batch: BATCH };
      summary.error += 1;
    }
  }

  // 生成推广链接（去重、分批）仅在未跳过时执行；若请求了 mock_promo，则写入本地 mock
  if (MOCK_PROMO) {
    await writeMockPromos(allSigns, PID);
  } else if (!SKIP_PROMO) {
    await generatePromotionsIfNeeded(allSigns, PID);
  } else {
    console.log('[pddDailyCacheBuild] skip promo generation due to flag');
  }

  console.log('[pddDailyCacheBuild] summary', summary);
  return { code: 200, message: 'daily cache built', summary };
};

function generateMockItems(cat_id, count, limit) {
  const n = Math.min(Math.max(Number(count) || 20, 1), limit);
  const items = [];
  for (let i = 0; i < n; i++) {
    const gid = Number(`${cat_id}${String(i + 1).padStart(3, '0')}`);
    const gsign = md5Upper(`${cat_id}-${i + 1}-mock-${todayKey()}`);
    items.push({
      goods_id: gid,
      goods_sign: gsign,
      goods_name: `Mock商品${i + 1}（类目${cat_id}）`,
      goods_image_url: '',
      min_group_price: 9900 + i * 100,
      min_normal_price: 10900 + i * 100,
      sales_tip: `已拼${(i + 1) * 1000}+`,
      has_coupon: i % 2 === 0,
      coupon_discount: i % 2 === 0 ? 500 : 0,
      coupon_start_time: Math.floor(Date.now() / 1000),
      coupon_end_time: Math.floor(Date.now() / 1000) + 7 * 24 * 3600,
      unified_tags: ['mock']
    });
  }
  return items;
}

async function upsertMockPromo(goods_sign, pid) {
  try {
    await db.collection('pdd_promo_cache').doc(goods_sign).set({
      data: {
        goods_sign,
        pid,
        refreshed_at: Date.now(),
        status: 'ok',
        we_app_info: { app_id: 'mock_app_id', page_path: `/pages/index/index?goods_sign=${goods_sign}` },
        weixin_short_link: `https://mock.weixin.qq.com/${goods_sign}`,
        schema_url: `pddmock://goods/${goods_sign}`,
        error: null,
      }
    });
  } catch (e) {
    console.warn('[pddDailyCacheBuild] upsert mock promo failed', goods_sign, e);
  }
}

async function writeMockPromos(goodsSigns, pid) {
  const unique = Array.from(new Set(goodsSigns.filter(Boolean)));
  for (const gs of unique) {
    await upsertMockPromo(gs, pid);
  }
}