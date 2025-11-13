const tasksCfg = require('../../data/tasks');
const { getLevelByExp, TOKEN_TO_EXP_RATE } = require('../../data/levels_v2');
const tokens = require('../../services/tokens');
const points = require('../../services/points');
const taskLog = require('../../services/taskLog');

Page({
  data: {
    stageId: 'toddler',
    levelTitle: '',
    totalPoints: 0,
    tokensHolding: 0,
    displayCategories: [],
    penaltyTasks: [
      { action: '说不文明语言', token: -3 },
      { action: '打人', token: -2 },
    ],
    enabledMap: {},
    countMap: {},
    showAddModal: false,
    showPenaltyModal: false,
    newTaskName: '',
    newTaskToken: '',
    showDeleteModal: false,
    deleteTarget: null,
    deleteAnimateId: '',
    overlayFillingId: ''
  },

  onLoad() {
    this.initData();
  },

  onShow() {
    this.refreshHeader();
    if (this.getTabBar) {
      const tb = this.getTabBar();
      if (tb && typeof tb.setData === 'function') tb.setData({ selected: 0 });
    }
  },

  initData() {
    const totalPoints = points.getTotalPoints();
    const levelTitle = getLevelByExp(totalPoints).title;
    const tokensHolding = tokens.getHolding();
    this.setData({ totalPoints, levelTitle, tokensHolding });
    // 先进行每日状态复位/加载，再构建类别，确保开关与次数正确
    this.resetDailyStateIfNeeded();
    this.buildCategories();
    this.updateComputedViews();
  },

  refreshHeader() {
    const totalPoints = points.getTotalPoints();
    const levelTitle = getLevelByExp(totalPoints).title;
    const tokensHolding = tokens.getHolding();
    this.setData({ totalPoints, levelTitle, tokensHolding });
  },

  buildCategories() {
    const stageId = this.data.stageId;
    const stage = (tasksCfg.stages || []).find(s => s.id === stageId) || { categories: [] };
    const enabledMap = { ...this.data.enabledMap };
    const countMap = { ...this.data.countMap };

    // 预设任务删除集合（按类别+名称持久化），确保删除后重建列表时过滤，并可正确重排索引
    const delKey = `deletedPreset:${stageId}`;
    const deletedSet = new Set(wx.getStorageSync(delKey) || []);

    const displayCategories = stage.categories
      .filter(c => !c.isPenalty)
      .map(c => ({
        id: c.id,
        title: c.title,
        tasks: c.tasks
          .filter(t => !deletedSet.has(`${c.id}::${t.name}`))
          .map((t, idx) => {
            const id = `${c.id}_${idx}_${t.name}`; // 为静态任务生成稳定 id，避免点击错位
            const key = `${c.id}::${t.name}`;
            const enabled = (key in enabledMap) ? !!enabledMap[key] : true;
            const count = countMap[key] || 0;
            return { id, name: t.name, condition: t.condition, token: t.token, enabled, count };
          })
      }))
      .filter(c => c.tasks && c.tasks.length > 0); // 卡片任务清空后自动移除该卡片

    // 追加“自定义任务”类别（如存在，置于顶部、紧随“添加新任务”按钮之后）
    const customKey = `customTasks:${stageId}`;
    const customTasks = wx.getStorageSync(customKey) || [];
    if (customTasks.length > 0) {
      displayCategories.unshift({
        id: 'custom',
        title: '自定义任务',
        tasks: customTasks.map(t => {
          const key = t.id ? `custom::${t.id}` : `custom::${t.name}`;
          const enabled = (key in enabledMap) ? !!enabledMap[key] : true;
          const count = countMap[key] || 0;
          return { id: t.id, name: t.name, condition: '自定义任务', token: t.token, enabled, count };
        })
      });
    }

    // 惩罚类
    const penaltyCat = stage.categories.find(c => c.isPenalty);
    const penaltyTasks = penaltyCat
      ? penaltyCat.tasks.map(p => {
          const key = `penalty::${p.action}`;
          const enabled = (key in enabledMap) ? !!enabledMap[key] : true;
          const count = countMap[key] || 0;
          return { action: p.action, token: p.token, enabled, count };
        })
      : [];

    // 默认启用开关（首次）
    penaltyTasks.forEach(p => {
      const key = `penalty::${p.action}`;
      if (!(key in enabledMap)) enabledMap[key] = true;
    });
    displayCategories.forEach(c => c.tasks.forEach(t => {
      const key = (c.id === 'custom' && t.id) ? `custom::${t.id}` : `${c.id}::${t.name}`;
      if (!(key in enabledMap)) enabledMap[key] = true;
    }));

    this.setData({ displayCategories, penaltyTasks, enabledMap, countMap });
  },

  updateComputedViews() {
    // 重新从 enabledMap/countMap 计算当前视图中的 enabled/count
    const { displayCategories, penaltyTasks, enabledMap, countMap } = this.data;
    const nextCats = displayCategories.map(c => ({
      ...c,
      tasks: c.tasks.map(t => ({
        ...t,
        enabled: !!enabledMap[(c.id === 'custom' && t.id) ? `custom::${t.id}` : `${c.id}::${t.name}`],
        count: countMap[(c.id === 'custom' && t.id) ? `custom::${t.id}` : `${c.id}::${t.name}`] || 0
      }))
    }));
    const nextPenalties = penaltyTasks.map(p => ({
      ...p,
      enabled: !!enabledMap[`penalty::${p.action}`],
      count: countMap[`penalty::${p.action}`] || 0
    }));
    this.setData({ displayCategories: nextCats, penaltyTasks: nextPenalties });
  },

  // 每天第一次启动重置次数与开关，但保留用户自定义任务
  resetDailyStateIfNeeded() {
    const today = new Date().toDateString();
    const lastDay = wx.getStorageSync('daily:lastDay');
    if (lastDay !== today) {
      wx.setStorageSync('daily:lastDay', today);
      // 清空当天计数与启用状态，保留自定义任务列表（自定义任务存储在 customTasks:stageId，不清理）
      this.setData({ countMap: {}, enabledMap: {} });
      wx.removeStorageSync('daily:countMap');
      wx.removeStorageSync('daily:enabledMap');
    } else {
      const countMap = wx.getStorageSync('daily:countMap') || {};
      const enabledMap = wx.getStorageSync('daily:enabledMap') || {};
      this.setData({ countMap, enabledMap });
    }
  },

  persistDaily() {
    wx.setStorageSync('daily:countMap', this.data.countMap);
    wx.setStorageSync('daily:enabledMap', this.data.enabledMap);
  },

  // 顶部年龄段切换
  setStage(e) {
    const id = e.currentTarget.dataset.id;
    if (id === this.data.stageId) return;
    this.setData({ stageId: id });
    // 切换年龄段后，重建列表并应用当前启用/次数状态
    this.buildCategories();
    this.updateComputedViews();
  },

  onSwitchChange(e) {
    const { cid, name, id } = e.currentTarget.dataset;
    const key = cid === 'custom' && id ? `custom::${id}` : `${cid}::${name}`;
    const enabledMap = { ...this.data.enabledMap };
    enabledMap[key] = e.detail.value;
    this.setData({ enabledMap });
    this.updateComputedViews();
    this.persistDaily();
  },
  onSwitchChangePenalty(e) {
    const { name } = e.currentTarget.dataset;
    const key = `penalty::${name}`;
    const enabledMap = { ...this.data.enabledMap, [key]: e.detail.value };
    this.setData({ enabledMap });
    this.updateComputedViews();
    this.persistDaily();
  },

  onPlusTap(e) {
    const { cid, name, id, token } = e.currentTarget.dataset;
    const key = cid === 'custom' && id ? `custom::${id}` : `${cid}::${name}`;

    // 若任务未启用，不处理
    const enabled = !!this.data.enabledMap[key];
    if (!enabled) return;

    const countMap = { ...this.data.countMap };
    countMap[key] = (countMap[key] || 0) + 1;
    this.setData({ countMap });
    this.updateComputedViews();

    const tokenNum = Number(token);
    const expDelta = tokenNum * TOKEN_TO_EXP_RATE;
    if (tokenNum >= 0) {
      tokens.addEarnedTokens(tokenNum);
      points.addPoints(expDelta);
      wx.showToast({ title: `代币+${tokenNum}，经验值+${expDelta}`, icon: 'none' });
    } else {
      tokens.spendTokens(Math.abs(tokenNum));
      points.addPoints(expDelta);
      wx.showToast({ title: `扣币${Math.abs(tokenNum)}，经验值${expDelta}`, icon: 'none' });
    }

    const catTitle = cid === 'penalty' ? '惩罚机制' : ((this.data.displayCategories.find(c => c.id === cid) || {}).title || '任务');
    taskLog.addTaskRecord({
      category: catTitle,
      categoryId: cid,
      taskName: name,
      count: 1,
      tokenDelta: tokenNum,
      expDelta,
      isManual: false,
      type: tokenNum < 0 ? 'penalty' : 'reward'
    });

    this.refreshHeader();
    this.persistDaily();
  },

  // 自定义任务弹窗
  openAddModal() {
    this.setData({ showAddModal: true, newTaskName: '', newTaskToken: '' });
  },
  closeAddModal() {
    this.setData({ showAddModal: false });
  },
  onInputTaskName(e) {
    this.setData({ newTaskName: e.detail.value });
  },
  onInputTaskToken(e) {
    this.setData({ newTaskToken: e.detail.value });
  },
  addCustomTask() {
    const stageId = this.data.stageId;
    const name = (this.data.newTaskName || '').trim();
    const token = parseInt(this.data.newTaskToken, 10);
    if (!name || !Number.isFinite(token) || token <= 0) {
      wx.showToast({ title: '请输入有效的任务名称与正整数代币', icon: 'none' });
      return;
    }
    const customKey = `customTasks:${stageId}`;
    const list = wx.getStorageSync(customKey) || [];
    const id = `ct_${stageId}_${Date.now()}`;
    list.push({ id, name, token });
    wx.setStorageSync(customKey, list);

    // 重建类别以展示“自定义任务”分组
    this.buildCategories();
    this.setData({ showAddModal: false });

    // 默认启用新任务（使用唯一 id 作为 key，避免联动）
    const key = `custom::${id}`;
    const enabledMap = { ...this.data.enabledMap, [key]: true };
    this.setData({ enabledMap });
    this.persistDaily();
  },

  openPenaltyModal() {
    this.setData({ showPenaltyModal: true });
  },

  closePenaltyModal() {
    this.setData({ showPenaltyModal: false });
  },
  stop() {
    // 阻止事件冒泡（用于点击弹窗内部不关闭）
  },
  // 长按删除：手势开始 1 秒触发，结束/取消清理定时器
  onTouchStartTask(e) {
    const { cid, id, name } = e.currentTarget.dataset;
    if (this._lpTimer) clearTimeout(this._lpTimer);
    this._lpTarget = { cid, id, name };
    // 显示覆盖层并开始填充动画
    this.setData({ overlayFillingId: id });
    // 下一帧添加 fill 类，触发 1s 宽度动画
    wx.nextTick(() => {
      const query = wx.createSelectorQuery();
      query.select(`.task-row [data-id="${id}"]`);
      // 由于 overlay 是独立视图，这里不需要查询尺寸，仅依赖 CSS 动画
    });
    this._lpTimer = setTimeout(() => {
      const target = this._lpTarget;
      if (!target) return;
      // 动画结束后弹窗（时间保持与原先一致）
      wx.showModal({
        title: '确认删除',
        content: `是否确认删除「${target.name}」？删除后可通过“添加新任务”重新创建。`
      }).then(res => {
        if (!res.confirm) return;
        this.setData({ deleteAnimateId: target.id });
        setTimeout(() => {
          this.performDelete(target);
          this.setData({ deleteAnimateId: '' });
        }, 200);
      }).catch(() => {});
      // 弹窗出现后，清理覆盖层状态
      this.setData({ overlayFillingId: '' });
    }, 1000);
  },
  onTouchEndTask() {
    if (this._lpTimer) {
      clearTimeout(this._lpTimer);
      this._lpTimer = null;
    }
    // 手势提前结束，取消覆盖层
    if (this.data.overlayFillingId) {
      this.setData({ overlayFillingId: '' });
    }
  },
  onCancelDelete() {
    this.setData({ showDeleteModal: false, deleteTarget: null });
  },
  performDelete(target) {
    if (!target) return;
    const { cid, id, name } = target;

    if (cid === 'custom') {
      const stageId = this.data.stageId;
      const customKey = `customTasks:${stageId}`;
      const list = wx.getStorageSync(customKey) || [];
      const next = list.filter(t => t.id !== id);
      wx.setStorageSync(customKey, next);
      // 清理启用与计数映射
      const enabledMap = { ...this.data.enabledMap };
      const countMap = { ...this.data.countMap };
      delete enabledMap[`custom::${id}`];
      delete countMap[`custom::${id}`];
      this.setData({ enabledMap, countMap });
    } else {
      // 预设任务删除：按类别+名称持久化
      const stageId = this.data.stageId;
      const delKey = `deletedPreset:${stageId}`;
      const arr = wx.getStorageSync(delKey) || [];
      const set = new Set(arr);
      set.add(`${cid}::${name}`);
      wx.setStorageSync(delKey, Array.from(set));
      // 清理启用与计数映射
      const enabledMap = { ...this.data.enabledMap };
      const countMap = { ...this.data.countMap };
      delete enabledMap[`${cid}::${name}`];
      delete countMap[`${cid}::${name}`];
      this.setData({ enabledMap, countMap });
    }

    // 重建与刷新视图；若卡片为空，将被自动移除
    this.buildCategories();
    this.updateComputedViews();
    this.persistDaily();
    // 兼容旧逻辑：关闭自定义弹窗状态（不再使用）
    this.setData({ showDeleteModal: false, deleteTarget: null });
  },
});