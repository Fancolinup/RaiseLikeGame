const cloud = require('wx-server-sdk');
const https = require('https');
const querystring = require('querystring');
const crypto = require('crypto');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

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

  // 打印完整请求报文（包含签名），用于联调排查
  console.log('[pddRecommend] request payload', {
    method,
    params: signedAll,
    body: postData,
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

function callPddRetry(method, biz, clientId, clientSecret, retries = 1) {
  return new Promise(async (resolve) => {
    let last = await callPdd(method, biz, clientId, clientSecret);
    let data = last || {};
    if ((data.error || data.error_response) && retries > 0) {
      await new Promise(r => setTimeout(r, 200));
      last = await callPdd(method, biz, clientId, clientSecret);
    }
    resolve(last);
  });
}

exports.main = async (event, context) => {
  const cat_id = Number(event.cat_id || 14933);
  const channel_type = Number(event.channel_type || 6);
  const limitInput = Number(event.limit || 20);
  const limit = Math.max(1, Math.min(50, limitInput));
  const offset = Number(event.offset || 0);

  const env = process.env || {};
  const CLIENT_ID = env.PDD_CLIENT_ID;
  const CLIENT_SECRET = env.PDD_CLIENT_SECRET;
  const PID = env.PDD_PID;

  const hasClientId = !!CLIENT_ID;
  const hasClientSecret = !!CLIENT_SECRET;
  const hasPid = !!PID;
  console.log('[pddRecommend] env', {
    hasClientId,
    hasClientSecret,
    hasPid,
    client_id_last4: CLIENT_ID ? String(CLIENT_ID).slice(-4) : null,
    pid_last4: PID ? String(PID).slice(-4) : null,
    cat_id,
    channel_type,
    limit,
    limit_capped: limit !== limitInput,
    offset,
  });

  if (!CLIENT_ID || !CLIENT_SECRET || !PID) {
    return { code: 400, message: 'PDD secrets not configured in cloud env', list: [], count: 0 };
  }
  // 推荐
  const biz = { pid: PID, cat_id, channel_type, limit, offset };
  console.log('[pddRecommend] request', { method: 'pdd.ddk.goods.recommend.get', biz });
  let resp = await callPddRetry('pdd.ddk.goods.recommend.get', biz, CLIENT_ID, CLIENT_SECRET, 1);
  if (resp.error) {
    console.warn('[pddRecommend] network error', resp.error);
    return { code: 502, message: resp.error, list: [], count: 0 };
  }
  if (resp.error_response) {
    console.warn('[pddRecommend] error_response', resp.error_response);
    // 回退到搜索接口，避免直接失败
    const page = Math.floor(offset / limit) + 1;
    const searchBiz = { pid: PID, cat_id, page, page_size: limit };
    console.log('[pddRecommend] fallback search (on error_response)', { method: 'pdd.ddk.goods.search', searchBiz });
    const searchResp = await callPddRetry('pdd.ddk.goods.search', searchBiz, CLIENT_ID, CLIENT_SECRET, 1);
    if (searchResp.error) {
      console.warn('[pddRecommend] search network error', searchResp.error);
      return { code: 502, message: searchResp.error, list: [], count: 0 };
    }
    if (searchResp.error_response) {
      console.warn('[pddRecommend] search error_response', searchResp.error_response);
      return {
        code: 502,
        message: searchResp.error_response.error_msg || 'error_response',
        error_code: searchResp.error_response.error_code,
        list: [],
        count: 0,
      };
    }
    const searchData = searchResp.goods_search_response || searchResp;
    const goods = (searchData && (searchData.goods_list || searchData.list || searchData.goods_info_list)) || [];
    const simplified = goods.map(g => ({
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
    const search_id = (searchData && searchData.search_id) || searchResp.search_id || null;
    console.log('[pddRecommend] result(fallback)', { source: 'search', goodsCount: Array.isArray(goods) ? goods.length : 0, count: simplified.length, search_id, page });
    return { code: 200, list: simplified, count: simplified.length, source: 'search', search_id };
  }
  let data = resp.goods_basic_detail_response || resp.goods_info_list || resp;
  let goods = Array.isArray(data) ? data : (data && (data.list || data.goods_list || data.goods_info_list) || []);
  let source = 'recommend';
  let search_id = null;
  // 回退：搜索
  if (!goods || goods.length === 0) {
    const page = Math.floor(offset / limit) + 1;
    const searchBiz = { pid: PID, cat_id, page, page_size: limit };
    console.log('[pddRecommend] fallback search', { method: 'pdd.ddk.goods.search', searchBiz });
    const searchResp = await callPddRetry('pdd.ddk.goods.search', searchBiz, CLIENT_ID, CLIENT_SECRET, 1);
    if (searchResp.error) {
      console.warn('[pddRecommend] search network error', searchResp.error);
      return { code: 502, message: searchResp.error, list: [], count: 0 };
    }
    if (searchResp.error_response) {
      console.warn('[pddRecommend] search error_response', searchResp.error_response);
      return {
        code: 502,
        message: searchResp.error_response.error_msg || 'error_response',
        error_code: searchResp.error_response.error_code,
        list: [],
        count: 0,
      };
    }
    const searchData = searchResp.goods_search_response || searchResp;
    goods = (searchData && (searchData.goods_list || searchData.list || searchData.goods_info_list)) || [];
    source = 'search';
    search_id = (searchData && searchData.search_id) || searchResp.search_id || null;
  } else {
    // 推荐流的 search_id 提取
    search_id = (data && data.search_id) || resp.search_id || null;
  }

  const simplified = goods.map(g => ({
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

  console.log('[pddRecommend] result', { source, goodsCount: Array.isArray(goods) ? goods.length : 0, count: simplified.length, search_id });
  return { code: 200, list: simplified, count: simplified.length, source, search_id };
};