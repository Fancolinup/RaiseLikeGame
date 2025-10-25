/**
 * 数据备份与恢复模块 + 云端同步
 * - 导出：打包所有关键存储为 JSON（字符串或对象）
 * - 导入：从 JSON 恢复，覆盖对应 key
 * - 云端：按频率（默认7天）写入云数据库 user_data_snapshots
 */
const KEYS = {
  TASK_LOG: 'task_records',
  REWARD_LOG: 'reward_records',
  POINTS_TOTAL: 'points_total',
  TOKENS_TOTAL_EARNED: 'tokens_total_earned',
  TOKENS_TOTAL_HOLDING: 'tokens_total_holding',
  CUSTOM_TASKS: 'custom_tasks'
};

const tasksCfg = require('../data/tasks.js');
const levels = require('../data/levels_v2.js');
const analytics = require('./analytics.js');

function exportAll(asString = true) {
  // 收集每个阶段的自定义任务
  const stageIds = (tasksCfg.stages || []).map(s => s.id);
  const customTasksMap = {};
  for (const sid of stageIds) {
    customTasksMap[sid] = wx.getStorageSync(`customTasks:${sid}`) || [];
  }
  const payload = {
    version: 1,
    exportedAt: Date.now(),
    data: {
      [KEYS.TASK_LOG]: wx.getStorageSync(KEYS.TASK_LOG) || [],
      [KEYS.REWARD_LOG]: wx.getStorageSync(KEYS.REWARD_LOG) || [],
      [KEYS.POINTS_TOTAL]: wx.getStorageSync(KEYS.POINTS_TOTAL) || 0,
      [KEYS.TOKENS_TOTAL_EARNED]: wx.getStorageSync(KEYS.TOKENS_TOTAL_EARNED) || 0,
      [KEYS.TOKENS_TOTAL_HOLDING]: wx.getStorageSync(KEYS.TOKENS_TOTAL_HOLDING) || 0,
      [KEYS.CUSTOM_TASKS]: customTasksMap
    }
  };
  return asString ? JSON.stringify(payload) : payload;
}

function importAll(input) {
  try {
    const obj = typeof input === 'string' ? JSON.parse(input) : input;
    if (!obj || !obj.data) return { ok: false, error: 'Invalid payload' };
    const d = obj.data;
    // 覆盖式恢复（安全类型转换）
    wx.setStorageSync(KEYS.TASK_LOG, Array.isArray(d[KEYS.TASK_LOG]) ? d[KEYS.TASK_LOG] : []);
    wx.setStorageSync(KEYS.REWARD_LOG, Array.isArray(d[KEYS.REWARD_LOG]) ? d[KEYS.REWARD_LOG] : []);
    wx.setStorageSync(KEYS.POINTS_TOTAL, typeof d[KEYS.POINTS_TOTAL] === 'number' ? d[KEYS.POINTS_TOTAL] : 0);
    wx.setStorageSync(KEYS.TOKENS_TOTAL_EARNED, typeof d[KEYS.TOKENS_TOTAL_EARNED] === 'number' ? d[KEYS.TOKENS_TOTAL_EARNED] : 0);
    wx.setStorageSync(KEYS.TOKENS_TOTAL_HOLDING, typeof d[KEYS.TOKENS_TOTAL_HOLDING] === 'number' ? d[KEYS.TOKENS_TOTAL_HOLDING] : 0);
    // 恢复各阶段的自定义任务
    const stageIds = (tasksCfg.stages || []).map(s => s.id);
    const customTasksMap = d[KEYS.CUSTOM_TASKS] || {};
    for (const sid of stageIds) {
      const list = Array.isArray(customTasksMap[sid]) ? customTasksMap[sid] : [];
      wx.setStorageSync(`customTasks:${sid}`, list);
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'Unknown error' };
  }
}

// =============== 云端同步与频率控制 ===============
function getSyncFrequencyDays() {
  const n = wx.getStorageSync('cloud:syncFreqDays');
  const safe = parseInt(n, 10);
  return Number.isFinite(safe) && safe >= 1 ? safe : 7;
}
function setSyncFrequencyDays(days) {
  const d = parseInt(days, 10);
  if (!Number.isFinite(d) || d < 1) return;
  wx.setStorageSync('cloud:syncFreqDays', d);
}
function shouldSyncNow(nowTs = Date.now()) {
  const last = wx.getStorageSync('cloud:lastSyncAt') || 0;
  const ms = nowTs - last;
  const needDays = getSyncFrequencyDays();
  return ms >= needDays * 24 * 60 * 60 * 1000;
}
function buildUserSnapshot() {
  const payload = exportAll(false);
  const overview = analytics.getCurrentOverview();
  return {
    exportedAt: payload.exportedAt,
    version: payload.version,
    configVersion: levels.CONFIG_VERSION,
    overview, // { tokens, exp, level }
    data: payload.data
  };
}
async function syncToCloud({ force = false } = {}) {
  try {
    if (!wx.cloud) {
      return { ok: false, error: 'wx.cloud 未初始化，请在 app.js 中调用 wx.cloud.init' };
    }
    if (!force && !shouldSyncNow()) {
      return { ok: false, skipped: true };
    }
    const db = wx.cloud.database();
    const snapshot = buildUserSnapshot();
    const res = await db.collection('user_data_snapshots').add({ data: snapshot });
    wx.setStorageSync('cloud:lastSyncAt', Date.now());
    return { ok: true, id: res && res._id ? res._id : undefined };
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'Cloud sync failed' };
  }
}
// =============== exports ===============
module.exports = {
  KEYS,
  exportAll,
  importAll,
  getSyncFrequencyDays,
  setSyncFrequencyDays,
  shouldSyncNow,
  buildUserSnapshot,
  syncToCloud
};