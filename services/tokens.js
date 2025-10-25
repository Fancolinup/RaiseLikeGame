/**
 * 代币总计记录：累计获得 totalEarned 与当前持有 holding
 * 存储 key: tokens_total_earned / tokens_total_holding
 */
const TOTAL_EARNED_KEY = 'tokens_total_earned';
const HOLDING_KEY = 'tokens_total_holding';

function getTotalEarned() {
  const v = wx.getStorageSync(TOTAL_EARNED_KEY);
  return typeof v === 'number' ? v : 0;
}

function getHolding() {
  const v = wx.getStorageSync(HOLDING_KEY);
  return typeof v === 'number' ? v : 0;
}

function setHolding(value) {
  const safe = Math.max(0, Number(value) || 0);
  wx.setStorageSync(HOLDING_KEY, safe);
  return safe;
}

function addEarnedTokens(amount) {
  const inc = Math.max(0, Number(amount) || 0);
  const totalEarned = getTotalEarned() + inc;
  wx.setStorageSync(TOTAL_EARNED_KEY, totalEarned);
  setHolding(getHolding() + inc);
  return { totalEarned, holding: getHolding() };
}

function spendTokens(amount) {
  const dec = Math.max(0, Number(amount) || 0);
  const holding = Math.max(0, getHolding() - dec);
  wx.setStorageSync(HOLDING_KEY, holding);
  return { holding };
}

function resetTokens() {
  wx.setStorageSync(TOTAL_EARNED_KEY, 0);
  wx.setStorageSync(HOLDING_KEY, 0);
}

function getTotals() {
  return { totalEarned: getTotalEarned(), holding: getHolding() };
}

module.exports = {
  getTotalEarned,
  getHolding,
  setHolding,
  addEarnedTokens,
  spendTokens,
  resetTokens,
  getTotals
};
