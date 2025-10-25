/**
 * 数据聚合与趋势分析模块
 * 来源：
 *  - 任务日志：key "task_records"（见 services/taskLog.js）
 *  - 奖励日志：key "reward_records"（见 services/rewardLog.js）
 *  - 代币与积分：services/tokens.js / services/points.js
 *
 * 提供：每日/区间/周/月汇总，最近 N 日趋势，当前总览
 */
const levels = require('../data/levels_v2.js');
const tokensSvc = require('./tokens.js');
const pointsSvc = require('./points.js');

const TASK_LOG_KEY = 'task_records';
const REWARD_LOG_KEY = 'reward_records';

function getTaskLogs() {
  return wx.getStorageSync(TASK_LOG_KEY) || [];
}
function getRewardLogs() {
  return wx.getStorageSync(REWARD_LOG_KEY) || [];
}

function clampInt(n) { return Math.max(0, parseInt(n, 10) || 0); }

function sum(arr, selector) {
  let s = 0; for (const x of arr) s += Number(selector(x)) || 0; return s;
}

function dateToStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getDailySummary(dateStr) {
  const tasks = getTaskLogs().filter(r => r.date === dateStr);
  const rewards = getRewardLogs().filter(r => r.date === dateStr);

  const tasksCount = sum(tasks, r => clampInt(r.count));
  const tokensEarned = sum(tasks.filter(r => (r.tokenDelta || 0) > 0), r => r.tokenDelta);
  const tokensSpentPenalty = sum(tasks.filter(r => (r.tokenDelta || 0) < 0), r => Math.abs(r.tokenDelta));
  const tokensSpentRewards = sum(rewards, r => clampInt(r.tokenSpent));
  const tokensSpent = tokensSpentPenalty + tokensSpentRewards;
  const expGained = sum(tasks, r => clampInt(r.expDelta));
  const rewardsCount = sum(rewards, r => clampInt(r.count));

  const netTokens = tokensEarned - tokensSpent;

  return { date: dateStr, tasksCount, rewardsCount, tokensEarned, tokensSpent, netTokens, expGained };
}

function getRangeSummary(startDateStr, endDateStr) {
  const inRange = d => d >= startDateStr && d <= endDateStr;
  const tasks = getTaskLogs().filter(r => inRange(r.date));
  const rewards = getRewardLogs().filter(r => inRange(r.date));

  const tasksCount = sum(tasks, r => clampInt(r.count));
  const tokensEarned = sum(tasks.filter(r => (r.tokenDelta || 0) > 0), r => r.tokenDelta);
  const tokensSpentPenalty = sum(tasks.filter(r => (r.tokenDelta || 0) < 0), r => Math.abs(r.tokenDelta));
  const tokensSpentRewards = sum(rewards, r => clampInt(r.tokenSpent));
  const tokensSpent = tokensSpentPenalty + tokensSpentRewards;
  const expGained = sum(tasks, r => clampInt(r.expDelta));
  const rewardsCount = sum(rewards, r => clampInt(r.count));
  const netTokens = tokensEarned - tokensSpent;

  return { start: startDateStr, end: endDateStr, tasksCount, rewardsCount, tokensEarned, tokensSpent, netTokens, expGained };
}

function getWeeklySummary(dateStr, weekStartsOn = 1 /* 0=Sunday,1=Monday */) {
  const d = new Date(dateStr);
  const day = d.getDay();
  const diffToStart = (day - weekStartsOn + 7) % 7;
  const start = new Date(d); start.setDate(d.getDate() - diffToStart);
  const end = new Date(start); end.setDate(start.getDate() + 6);
  return getRangeSummary(dateToStr(start), dateToStr(end));
}

function getMonthlySummary(year, month /* 1-12 */) {
  const start = new Date(year, month - 1, 1);
  const end = new Date(year, month, 0);
  return getRangeSummary(dateToStr(start), dateToStr(end));
}

function getTrendSeriesLastNDays(n = 7) {
  const days = clampInt(n);
  const today = new Date();
  const labels = [];
  const tasksCounts = [];
  const rewardsCounts = [];
  const tokensEarnedList = [];
  const tokensSpentList = [];
  const netTokensList = [];
  const expGainedList = [];

  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today); d.setDate(today.getDate() - i);
    const ds = dateToStr(d);
    const s = getDailySummary(ds);
    labels.push(ds);
    tasksCounts.push(s.tasksCount);
    rewardsCounts.push(s.rewardsCount);
    tokensEarnedList.push(s.tokensEarned);
    tokensSpentList.push(s.tokensSpent);
    netTokensList.push(s.netTokens);
    expGainedList.push(s.expGained);
  }

  return {
    labels,
    series: {
      tasksCounts,
      rewardsCounts,
      tokensEarned: tokensEarnedList,
      tokensSpent: tokensSpentList,
      netTokens: netTokensList,
      expGained: expGainedList
    }
  };
}

function getCurrentOverview() {
  const tokens = tokensSvc.getTotals();
  const exp = pointsSvc.getTotalPoints();
  const level = levels.getLevelByExp(exp);
  return { tokens, exp, level };
}

module.exports = {
  getDailySummary,
  getRangeSummary,
  getWeeklySummary,
  getMonthlySummary,
  getTrendSeriesLastNDays,
  getCurrentOverview
};