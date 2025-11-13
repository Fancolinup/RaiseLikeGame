const rewardsCfg = require('../../data/rewards.js');
const tokensSvc = require('../../services/tokens.js');
const rewardLog = require('../../services/rewardLog.js');
const points = require('../../services/points.js');
// const levelsMod = require('../../data/levels.js'); // moved to runtime require inside functions to avoid stale cache
const taskLog = require('../../services/taskLog.js');

Page({
  data: {
    stageId: 'toddler',
    tokensHolding: 0,
    displayRewards: [],
    countMap: {},
    showAddModal: false,
    newRewardName: '',
    newRewardCost: '',
    newRewardDetail: '',
    // 成长记录模块数据
    progressPercent: 0,
    currentLevelTitle: '',
    currentLevelColor: '#1f2d3d',
    heatmapDays: [], // [{ date, colorClass }]
    summary: { excellent: 0, good: 0, average: 0 },
    hasUserData: true
  },

  onLoad() {
    this.refreshHeader();
    this.updateDisplayRewards();
    this.resetDailyIfNeeded();
    // 加日志：页面加载时打印当前 points_total
    try {
      const pts = wx.getStorageSync('points_total');
      console.log('[Rewards] onLoad points_total:', pts);
    } catch (e) {}
    this.updateGrowthModule();
  },

  onShow() {
    this.refreshHeader();
    this.updateDisplayRewards();
    // 加日志：页面显示时打印当前 points_total
    try {
      const pts = wx.getStorageSync('points_total');
      console.log('[Rewards] onShow points_total:', pts);
    } catch (e) {}
    this.updateGrowthModule();
    if (this.getTabBar) {
      const tb = this.getTabBar();
      if (tb && typeof tb.setData === 'function') tb.setData({ selected: 1 });
    }
  },

  updateGrowthModule() {
    // 进度与等级（动态读取最新 levels 配置）
    const levelsMod = require('../../data/levels_v2.js'); // runtime load to avoid stale cache
    const { LEVELS, getLevelByExp, CONFIG_VERSION } = levelsMod;
    let currentExp = points.getTotalPoints();
    const hasUserData = Number(currentExp) > 0;

    const curLevel = getLevelByExp(currentExp);
    // 以经验区间直接定位当前等级索引，避免因标题匹配导致的错位
    const curIdx = LEVELS.findIndex(l => currentExp >= l.min && currentExp <= l.max);
    const nextLevel = LEVELS[Math.min(curIdx + 1, LEVELS.length - 1)];
    const baseMin = curLevel.min;
    const targetExp = nextLevel.min;
    // 进度百分比以下一等级的最低经验值为分母，符合“当前/下一级所需”的展示
    const progressAbs = Math.floor(((currentExp - baseMin) / Math.max(1, (targetExp - baseMin))) * 100);
    const progressPercent = Math.max(0, Math.min(100, progressAbs));
    const levelProgressCurrent = Math.max(0, currentExp - baseMin);
    const levelProgressRequired = Math.max(1, targetExp - baseMin);

    // 运行时日志：验证是否加载到最新 LEVELS 以及 nextLevelExp
    console.log('[Rewards] CONFIG_VERSION:', CONFIG_VERSION);
    console.log('[Rewards] LEVELS snapshot:', LEVELS);
    console.log('[Rewards] currentExp:', currentExp, 'curIdx:', curIdx, 'curLevel:', curLevel && curLevel.title, 'nextLevel:', nextLevel && nextLevel.title, 'nextLevelExp(min):', targetExp);
    console.log('[Rewards] first two mins:', LEVELS[0] && LEVELS[0].min, LEVELS[1] && LEVELS[1].min);

    // 热力图（过去30天）
    const days = [];
    let excellent = 0, good = 0, average = 0;
    for (let i = 29; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = taskLog.formatDate(d);
      const items = taskLog.getTaskRecordsByDate(dateStr);
      const hasDataDay = Array.isArray(items) && items.length > 0;
      let colorClass = 'dot-red'; // default low activity
      if (hasDataDay) {
        let doneCount = 0;
        items.forEach(r => { if (r.type !== 'penalty') doneCount += Number(r.count) || 0; });
        if (doneCount < 3) { colorClass = 'dot-red'; average++; }
        else if (doneCount < 5) { colorClass = 'dot-yellow'; good++; }
        else { colorClass = 'dot-green'; excellent++; }
      } else {
        // 当天未获取到用户数据：显示空心圆，不计入任何颜色统计
        colorClass = 'dot-red';
      }
      days.push({ date: dateStr, colorClass, hollow: !hasDataDay }); // add to heatmap
    }


    this.setData({
      progressPercent,
      currentLevelTitle: curLevel.title,
      currentLevelColor: curLevel.color || '#1f2d3d',
      heatmapDays: days,
      summary: { excellent, good, average },
      currentExp,
      nextLevelExp: targetExp,
      levelProgressCurrent,
      levelProgressRequired,
      hasUserData
    });
  },

  refreshHeader() {
    const { holding } = tokensSvc.getTotals();
    this.setData({ tokensHolding: holding });
  },

  updateDisplayRewards() {
    // 防止旧缓存导致页面逻辑不刷新：在渲染奖励列表前刷新 LEVELS
    try {
      const levelsMod = require('../../data/levels_v2.js');
      console.log('[Rewards] CONFIG_VERSION (updateDisplayRewards):', levelsMod.CONFIG_VERSION);
      console.log('[Rewards] refresh LEVELS before display:', levelsMod.LEVELS);
    } catch (e) {}
    const stage = (rewardsCfg.stages || []).find(s => s.id === this.data.stageId) || { rewards: [] };
    const normalizeType = (t) => {
      const s = String(t || '').toLowerCase();
      if (/实物型|physical/.test(s)) return 'physical';
      if (/陪伴型|companion/.test(s)) return 'companion';
      if (/体验型|experiential|体验|游|行|郊|户外|outdoor|travel|trip/.test(s)) return 'experiential';
      if (/零食|snack/.test(s)) return 'snack';
      if (/书|读|book/.test(s)) return 'book';
      if (/娱|动|视|游|entertain|game|tv|anime/.test(s)) return 'entertainment';
      return 'custom';
    };

    const preset = stage.rewards.map(r => ({
      key: `${this.data.stageId}::${r.name}`,
      name: r.name,
      type: r.type,
      typeEn: normalizeType(r.type),
      content: r.content,
      costToken: r.costToken,
      iconClass: this.pickIconClass(r)
    }));
    const customKey = `customReward:${this.data.stageId}`;
    const rawCustom = wx.getStorageSync(customKey) || [];
    const customList = rawCustom.map(cr => ({
      key: `custom::${cr.id}`,
      name: cr.name,
      type: cr.type || '自定义',
      typeEn: normalizeType(cr.type || '自定义'),
      content: cr.content || '',
      costToken: cr.costToken,
      iconClass: 'icon-star'
    }));
    // 展示顺序：自定义奖励在前（新添加的优先展示），系统奖励在后
    const ordered = [...customList, ...preset].map(item => ({
      ...item,
      content: item.content || '—'
    }));
    this.setData({ displayRewards: ordered });
  },

  pickIconClass(r) {
    const name = r.name || '';
    if (/冰淇淋|零食|冰/.test(name)) return 'icon-icecream';
    if (/故事|书|新书/.test(name)) return 'icon-book';
    if (/游乐场|旅行|郊游/.test(name)) return 'icon-ticket';
    if (/电视|动画|游戏/.test(name)) return 'icon-game';
    return 'icon-star';
  },

  onStageSwitch(e) {
    const id = e.currentTarget.dataset.id;
    if (id === this.data.stageId) return;
    if (this._switching) return; // 简单防抖：正在切换时忽略
    this._switching = true;
    this.setData({ stageId: id });
    this.updateDisplayRewards();
    setTimeout(() => { this._switching = false; }, 200);
  },

  onRedeemTap(e) {
    const { key, name, type, cost } = e.currentTarget.dataset;
    const costToken = Number(cost);

    if (this.data.tokensHolding < costToken) {
      wx.showToast({ title: '代币不足，暂不可兑换', icon: 'none' });
      return;
    }

    // 方案3：价格胶囊按钮直接作为兑换按钮
    wx.showModal({
      title: '确认兑换',
      content: `是否确认兑换「${name}」？将消耗代币 ${costToken}`,
    }).then(res => {
      if (!res.confirm) return;
      const spent = tokensSvc.spendTokens(costToken);
      this.refreshHeader();

      rewardLog.addRewardRecord({ rewardName: name, rewardType: type, count: 1, tokenSpent: costToken, isManual: false });

      const countMap = { ...this.data.countMap };
      countMap[key] = (countMap[key] || 0) + 1;
      this.setData({ countMap });

      wx.showToast({ title: '兑换成功', icon: 'success' });
    }).catch(() => {});
  },

  openAddModal() {
    this.setData({ showAddModal: true, newRewardName: '', newRewardCost: '', newRewardDetail: '' });
  },
  closeAddModal() { this.setData({ showAddModal: false }); },

  onInputRewardName(e) { this.setData({ newRewardName: e.detail.value }); },
  onInputRewardCost(e) { this.setData({ newRewardCost: e.detail.value }); },
  onInputRewardDetail(e) { this.setData({ newRewardDetail: e.detail.value }); },

  confirmAddReward() {
    const name = (this.data.newRewardName || '').trim();
    const costToken = Math.max(0, parseInt(this.data.newRewardCost, 10) || 0);
    const detail = (this.data.newRewardDetail || '').trim();
    if (!name) { wx.showToast({ title: '请输入奖励名称', icon: 'none' }); return; }
    if (!costToken) { wx.showToast({ title: '请输入消耗代币（正整数）', icon: 'none' }); return; }

    const key = `customReward:${this.data.stageId}`;
    const id = `cr_${this.data.stageId}_${Date.now()}`;
    const customList = wx.getStorageSync(key) || [];
    // 新增奖励插入到列表最前面（最新的在最上）
    customList.unshift({ id, name, costToken, type: '自定义', content: detail });
    wx.setStorageSync(key, customList);

    this.setData({ showAddModal: false });
    this.updateDisplayRewards();
  },

  resetDailyIfNeeded() {
    // 简化：若日期变化则重置当日兑换计数（保留自定义奖励）
    const today = rewardLog.formatDate();
    const SNAP_KEY = 'rewards_daily_snap_date';
    const last = wx.getStorageSync(SNAP_KEY);
    if (last !== today) {
      // 重置计数（仅本页内存数据），清理 reward_records 中跨日显示由 analytics 汇总处理
      this.setData({ countMap: {} });
      wx.setStorageSync(SNAP_KEY, today);
    }
  },

  // 页面进度统计与热力图数据（用于奖励页的概览展示）
  stop() {}
});