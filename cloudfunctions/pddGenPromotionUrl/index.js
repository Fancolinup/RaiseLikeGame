// 云函数入口文件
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
    req.setTimeout(10000, () => { req.destroy(new Error('timeout')); });
    req.write(postData);
    req.end();
  });
}

exports.main = async (event, context) => {
  const env = process.env || {};
  const CLIENT_ID = env.PDD_CLIENT_ID;
  const CLIENT_SECRET = env.PDD_CLIENT_SECRET;
  const PID = env.PDD_PID;

  const hasClientId = !!CLIENT_ID;
  const hasClientSecret = !!CLIENT_SECRET;
  const hasPid = !!PID;
  const goods_sign = event.goods_sign || '';
  const search_id = event.search_id || '';
  // 平台模式：不传 custom_parameters，避免用户被授权备案为推手
  // const CUSTOM_PARAMETERS = (env.PDD_CUSTOM_PARAMETERS || '').trim(); // 禁用：无条件不传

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
  if (!goods_sign) {
    return { code: 400, message: 'missing goods_sign' };
  }

  const biz = {
    p_id: PID,
    // 仅使用 goods_sign_list（官方已下线 goods_id）
    goods_sign_list: JSON.stringify([goods_sign]),
    search_id: search_id || undefined,
    // 布尔开关使用 1/0，避免布尔解析差异导致签名不一致
    generate_we_app: true,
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
  const first = Array.isArray(list) && list.length ? list[0] : {};

  const we_app_info = first.we_app_info || null;
  const weixin_short_link = first.weixin_short_link || null;
  const schema_url = first.schema_url || first.app_h5_url || first.we_app_web_view_url || first.mobile_url || first.url || null;

  console.log('[pddGenPromotionUrl] result', {
    has_we_app_info: !!we_app_info,
    has_weixin_short_link: !!weixin_short_link,
    has_schema_or_h5: !!schema_url,
  });

  return {
    code: 200,
    we_app_info,
    weixin_short_link,
    schema_url,
    raw_response: resp,
    raw_text: rawText,
    request_params: reqParams,
    request_body_preview: bodyPreview,
  };
};