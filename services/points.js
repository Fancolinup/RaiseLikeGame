/**
 * 积分（经验值）总计记录
 * 存储 key: points_total
 */
const POINTS_KEY = 'points_total';

function getTotalPoints() {
  const v = wx.getStorageSync(POINTS_KEY);
  return typeof v === 'number' ? v : 0;
}

function setTotalPoints(total) {
  const safe = Math.max(0, Number(total) || 0);
  wx.setStorageSync(POINTS_KEY, safe);
  return safe;
}

function addPoints(delta) {
  const cur = getTotalPoints();
  const next = Math.max(0, cur + (Number(delta) || 0));
  wx.setStorageSync(POINTS_KEY, next);
  return next;
}

function resetPoints() {
  wx.setStorageSync(POINTS_KEY, 0);
}

module.exports = {
  getTotalPoints,
  setTotalPoints,
  addPoints,
  resetPoints
};
