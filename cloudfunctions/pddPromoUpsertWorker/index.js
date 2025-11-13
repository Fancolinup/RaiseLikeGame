// 云函数入口文件
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 复用 pddGenPromotionUrl 的落库结构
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
    console.warn('[pddPromoUpsertWorker] upsert promo failed', goods_sign, e);
    throw e;
  }
}

function normalizeEntry(entry) {
  // 支持两种负载格式：
  // 1) { goods_sign, pid, promo: { code, we_app_info, weixin_short_link, schema_url, we_app_web_view_url, message } }
  // 2) { goods_sign, pid, status, we_app_info, weixin_short_link, schema_url, we_app_web_view_url, error }
  const goods_sign = entry.goods_sign;
  const pid = entry.pid;
  if (entry.promo && typeof entry.promo === 'object') {
    const p = entry.promo;
    return { goods_sign, pid, promo: {
      code: p.code || (entry.status === 'ok' ? 200 : 500),
      we_app_info: p.we_app_info || null,
      weixin_short_link: p.weixin_short_link || null,
      schema_url: p.schema_url || null,
      we_app_web_view_url: p.we_app_web_view_url || null,
      message: p.message || null,
      error_code: p.error_code || null,
    } };
  }
  return { goods_sign, pid, promo: {
    code: entry.status === 'ok' ? 200 : 500,
    we_app_info: entry.we_app_info || null,
    weixin_short_link: entry.weixin_short_link || null,
    schema_url: entry.schema_url || null,
    we_app_web_view_url: entry.we_app_web_view_url || null,
    message: entry.error || null,
    error_code: null,
  } };
}

async function runUpsertTask(doc) {
  const payload = doc.payload || {};
  const promos = Array.isArray(payload.promos) ? payload.promos.filter(Boolean) : [];
  if (!promos.length) return { count: 0 };

  // 控制单次处理上限，避免写库过载
  const MAX_PER_RUN = typeof payload.max_per_run === 'number' ? Math.max(1, Math.min(100, payload.max_per_run)) : 50;
  const batch = promos.slice(0, MAX_PER_RUN).map(normalizeEntry);

  let ok = 0, fail = 0;
  for (const item of batch) {
    try {
      await upsertPromo(item.goods_sign, item.pid, item.promo);
      ok += 1;
    } catch (e) {
      fail += 1;
    }
  }
  console.log('[pddPromoUpsertWorker] upsert batch done', { ok, fail, total: batch.length });
  return { ok, fail, total: batch.length };
}

async function processUpsertQueue() {
  const nowTs = Date.now();
  try {
    const r = await db.collection('pdd_retry_queue').where({
      type: 'upsert_promos',
      next_run_ts: db.command.lte(nowTs),
      stopped: db.command.neq(true)
    }).limit(20).get();
    const docs = r.data || [];
    for (const doc of docs) {
      try {
        const res = await runUpsertTask(doc);
        await db.collection('pdd_retry_queue').doc(doc._id).remove();
      } catch (e) {
        const attempt = (doc.attempt || 1) + 1;
        const next = nowTs + 5 * 60 * 1000; // 5分钟后重试
        if (attempt <= 3) {
          await db.collection('pdd_retry_queue').doc(doc._id).update({
            data: { attempt, next_run_ts: next, updated_at: nowTs }
          });
        } else {
          await db.collection('pdd_retry_queue').doc(doc._id).update({
            data: { stopped: true, last_error: String(e.message || e), updated_at: nowTs }
          });
        }
      }
    }
  } catch (e) {
    console.warn('[pddPromoUpsertWorker] process upsert queue failed', e);
  }
}

exports.main = async (event, context) => {
  await processUpsertQueue();
  return { code: 200, message: 'ok' };
};