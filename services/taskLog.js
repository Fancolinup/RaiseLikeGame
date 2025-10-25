/**
 * 任务完成记录（每日）
 * 字段：日期 date、任务大类 category/categoryId、具体任务 taskName、完成次数 count、代币变动 tokenDelta、积分（经验）变动 expDelta、是否为手动 isManual、类型（奖励/惩罚）type
 * 存储：wx.setStorageSync / wx.getStorageSync（key: task_records）
 */
const levels = require('../data/levels_v2.js');

const TASK_LOG_KEY = 'task_records';

function formatDate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getAllTaskRecords() {
  return wx.getStorageSync(TASK_LOG_KEY) || [];
}

function saveAllTaskRecords(list) {
  wx.setStorageSync(TASK_LOG_KEY, list || []);
}

/**
 * 新增任务完成记录，并更新代币与积分总计
 */
function addTaskRecord({
  date = formatDate(),
  category,
  categoryId,
  taskName,
  count = 1,
  tokenDelta = 0,
  expDelta, // 可选：未传时按关系计算（仅正向代币计算经验）
  isManual = false,
  type // 可选：reward|penalty；未传则根据 tokenDelta 自动判定
}) {
  const list = getAllTaskRecords();
  const recordType = type || (tokenDelta < 0 ? 'penalty' : 'reward');
  const exp = typeof expDelta === 'number'
    ? expDelta
    : (tokenDelta > 0 ? levels.calcExpFromTokens(tokenDelta) : 0);

  const entry = {
    date,
    category,
    categoryId,
    taskName,
    count,
    tokenDelta,
    expDelta: exp,
    isManual,
    type: recordType
  };

  list.push(entry);
  saveAllTaskRecords(list);
  
  // 过去这里会同步更新总代币与总积分，导致与页面逻辑重复加减，引发“乘以2”的问题。
  // 已移除：由页面事件（如 pages/tasks/tasks.js 的 onPlusTap）负责更新 tokens/points。
  return entry;
}

function getTaskRecordsByDate(dateStr) {
  const list = getAllTaskRecords();
  return list.filter(i => i.date === dateStr);
}

function clearTaskRecords() {
  saveAllTaskRecords([]);
}

module.exports = {
  addTaskRecord,
  getAllTaskRecords,
  getTaskRecordsByDate,
  clearTaskRecords,
  formatDate
};
