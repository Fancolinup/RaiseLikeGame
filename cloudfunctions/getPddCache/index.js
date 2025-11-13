// 云函数入口文件
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV }); // 使用当前云环境

const db = cloud.database();

function todayKey(ts = Date.now()) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function readGoodsCacheByCat(cat_id, date_key) {
  try {
    const docId = `${cat_id}_${date_key}`;
    const r = await db.collection('pdd_goods_cache').doc(docId).get();
    return r.data || null;
  } catch (e) {
    return null;
  }
}

async function readPromoMap(goodsSigns) {
  const _ = db.command;
  const unique = Array.from(new Set((goodsSigns || []).filter(Boolean)));
  const map = {};
  const chunk = 100;
  for (let i = 0; i < unique.length; i += chunk) {
    const part = unique.slice(i, i + chunk);
    const r = await db.collection('pdd_promo_cache').where({ goods_sign: _.in(part) }).limit(part.length).get();
    (r.data || []).forEach(doc => { map[doc.goods_sign] = doc; });
  }
  return map;
}

exports.main = async (event, context) => {
  const date_key = event.date_key || todayKey();
  let cat_ids = [];
  if (Array.isArray(event.cat_ids) && event.cat_ids.length) {
    cat_ids = event.cat_ids.map(Number).filter(n => Number.isFinite(n));
  } else if (typeof event.cat_id !== 'undefined') {
    cat_ids = [Number(event.cat_id)].filter(n => Number.isFinite(n));
  }
  if (!cat_ids.length) {
    // 默认类目（与 pddDailyCacheBuild 一致）
    cat_ids = [14933, 14966, 16072, 15618, 8790, 15083];
  }

  const needPromoMap = !!event.include_promo_map;
  // 新增：支持按请求限制返回的商品数量（用于调试缩短日志）
  const limitCount = Number(event.limit);
  // 新增：仅返回 promo_map（不返回 merged_items），进一步缩短响应体
  const onlyPromoMap = !!event.only_promo_map;

  const out = { code: 200, date_key, cats: [], merged_items: needPromoMap || !onlyPromoMap ? [] : [], promo_map: needPromoMap ? {} : undefined };
  for (const cid of cat_ids) {
    let cache = await readGoodsCacheByCat(cid, date_key);
    // 若当日缺失，尝试回退到前一日（最多回退 2 天）
    if (!cache) {
      const d = new Date(date_key);
      for (let i = 1; i <= 2 && !cache; i++) {
        const prev = new Date(d.getTime() - i * 24 * 3600 * 1000);
        const prevKey = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}-${String(prev.getDate()).padStart(2, '0')}`;
        cache = await readGoodsCacheByCat(cid, prevKey);
        if (cache) {
          cache.date_key = prevKey;
        }
      }
    }
    if (!cache) {
      out.cats.push({ cat_id: cid, count: 0, source: 'none' });
      continue;
    }
    out.cats.push({ cat_id: cid, count: cache.count || (cache.items || []).length, source: cache.source || 'unknown', date_key: cache.date_key || date_key });
    out.merged_items = out.merged_items.concat(cache.items || []);
  }

  // 去重（按 goods_sign）保持顺序（不再使用 goods_id 作为回退）
  const seen = new Set();
  out.merged_items = out.merged_items.filter(it => {
    const gs = it.goods_sign;
    if (!gs) return false;
    if (seen.has(gs)) return false;
    seen.add(gs);
    return true;
  });

  // 新增：若提供了 limit 参数，仅返回前 limit 条商品（并相应仅构造这些商品的 promo_map）
  if (Number.isFinite(limitCount) && limitCount > 0) {
    out.merged_items = out.merged_items.slice(0, limitCount);
  }

  if (needPromoMap) {
    const goodsSigns = out.merged_items.map(it => it.goods_sign).filter(Boolean);
    out.promo_map = await readPromoMap(goodsSigns);
  }

  // 新增：如果只需要 promo_map，则清空 merged_items，并提供精简的摘要信息
  if (onlyPromoMap) {
    out.summary = {
      cats_count: out.cats.length,
      merged_items_count: out.merged_items.length,
      promo_keys_count: Object.keys(out.promo_map || {}).length,
    };
    out.merged_items = [];
  }

  return out;
}