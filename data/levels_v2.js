/**
 * RaiseLikeGame 升级系统配置
 * - 经验值区间（EXP）与职级名称映射
 * - 经验与代币关系：1 代币 = 10 EXP
 */

const LEVELS = [
  { min: 0, max: 499, title: "小小新兵", en: "Novice", color: "#3b82f6" },
  { min: 500, max: 999, title: "见习冒险者", en: "Apprentice", color: "#22c55e" },
  { min: 1000, max: 1999, title: "正式成员", en: "Adventurer", color: "#f59e0b" },
  { min: 2000, max: 2999, title: "精英冒险者", en: "Elite Adventurer", color: "#a855f7" },
  { min: 3000, max: 4999, title: "小队长", en: "Squad Leader", color: "#ef4444" },
  { min: 5000, max: 6999, title: "高级探索者", en: "Senior Explorer", color: "#14b8a6" },
  { min: 7000, max: 9999, title: "荣耀骑士", en: "Knight of Honor", color: "#8b5cf6" },
  { min: 10000, max: 14999, title: "公会先锋", en: "Guild Vanguard", color: "#84cc16" },
  { min: 15000, max: 19999, title: "大师级冒险者", en: "Master Adventurer", color: "#06b6d4" },
  { min: 20000, max: 29999, title: "公会导师", en: "Guild Mentor", color: "#f43f5e" },
  { min: 30000, max: Infinity, title: "传说级英雄", en: "Legendary Hero", color: "#ea580c" }
];

const TOKEN_TO_EXP_RATE = 10; // 每获得 1 代币，增加 10 经验

/**
 * 根据经验值获取当前职级
 * @param {number} exp
 * @returns {{title: string, en: string, min: number, max: number}}
 */
function getLevelByExp(exp) {
  for (const level of LEVELS) {
    if (exp >= level.min && exp <= level.max) return level;
  }
  // Infinity 上界的等级也能匹配到，这里作为兜底返回最高级
  return LEVELS[LEVELS.length - 1];
}

/**
 * 根据代币数量计算经验值
 * @param {number} tokens
 * @returns {number}
 */
function calcExpFromTokens(tokens) {
  return Math.max(0, Math.floor(tokens * TOKEN_TO_EXP_RATE));
}
const CONFIG_VERSION = 'levels_v2-2025-10-22-01';

module.exports = {
  LEVELS,
  TOKEN_TO_EXP_RATE,
  getLevelByExp,
  calcExpFromTokens,
  CONFIG_VERSION
};
