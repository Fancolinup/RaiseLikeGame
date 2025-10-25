/**
 * 奖励兑换记录（每日）
 * 字段：日期 date、奖励名称 rewardName、奖励类型 rewardType、兑换次数 count、消耗代币 tokenSpent、是否为手动 isManual
 * 存储：wx.setStorageSync / wx.getStorageSync（key: reward_records）
 */
// 移除副作用：不再在日志里扣除代币，仅负责记录

const REWARD_LOG_KEY = 'reward_records';

function formatDate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getAllRewardRecords() {
  return wx.getStorageSync(REWARD_LOG_KEY) || [];
}

function saveAllRewardRecords(list) {
  wx.setStorageSync(REWARD_LOG_KEY, list || []);
}

function addRewardRecord({
  date = formatDate(),
  rewardName,
  rewardType,
  count = 1,
  tokenSpent = 0,
  isManual = false
}) {
  const list = getAllRewardRecords();
  const entry = {
    date,
    rewardName,
    rewardType,
    count,
    tokenSpent,
    isManual
  };
  list.push(entry);
  saveAllRewardRecords(list);
  // 过去这里会再次扣代币，导致与页面逻辑重复扣除；已移除。
  return entry;
}

function getRewardRecordsByDate(dateStr) {
  const list = getAllRewardRecords();
  return list.filter(i => i.date === dateStr);
}

function clearRewardRecords() {
  saveAllRewardRecords([]);
}

module.exports = {
  addRewardRecord,
  getAllRewardRecords,
  getRewardRecordsByDate,
  clearRewardRecords,
  formatDate
};
