Page({
  data: {
    activeCategory: 'clothes',
    goods: [
      // 模拟数据（扩充，便于测试上下滑动效果）
      { id: 'p1', title: '英语启蒙绘本套装（0-6岁）', img: '/assets/token.png', priceNow: 59, priceOld: 99, sold: 1234, left: 87, tags: ['5元福利券','正品发票','48小时发货'], cat: 'english' },
      { id: 'p2', title: '自然拼读点读笔（ABC）', img: '/assets/token.png', priceNow: 199, priceOld: 299, sold: 876, left: 16, tags: ['正品发票'], cat: 'english' },
      { id: 'p3', title: '英语趣味练习册（每日一题）', img: '/assets/token.png', priceNow: 29, priceOld: 49, sold: 642, left: 205, tags: ['48小时发货'], cat: 'english' },
      { id: 'p4', title: '少儿英语点读书包套装', img: '/assets/token.png', priceNow: 229, priceOld: 329, sold: 418, left: 34, tags: ['5元福利券'], cat: 'english' },

      { id: 'p5', title: '益智磁力片 120片装', img: '/assets/token.png', priceNow: 129, priceOld: 189, sold: 562, left: 119, tags: ['正品发票','48小时发货'], cat: 'toys' },
      { id: 'p6', title: '少儿编程机器人', img: '/assets/token.png', priceNow: 399, priceOld: 599, sold: 231, left: 9, tags: ['5元福利券'], cat: 'toys' },
      { id: 'p7', title: '乐高积木进阶套组', img: '/assets/token.png', priceNow: 199, priceOld: 259, sold: 1123, left: 62, tags: ['48小时发货'], cat: 'toys' },
      { id: 'p8', title: '趣味拼图大全（300片）', img: '/assets/token.png', priceNow: 49, priceOld: 79, sold: 812, left: 245, tags: ['正品发票'], cat: 'toys' },

      { id: 'p9', title: '春秋童装三件套（纯棉）', img: '/assets/token.png', priceNow: 89, priceOld: 129, sold: 998, left: 120, tags: ['5元福利券','正品发票'], cat: 'clothes' },
      { id: 'p10', title: '儿童运动鞋（防滑）', img: '/assets/token.png', priceNow: 149, priceOld: 199, sold: 412, left: 53, tags: ['48小时发货'], cat: 'clothes' },
      { id: 'p11', title: '保暖外套（透气防风）', img: '/assets/token.png', priceNow: 199, priceOld: 299, sold: 328, left: 33, tags: ['正品发票'], cat: 'clothes' },
      { id: 'p12', title: '舒适棉袜 10 双装', img: '/assets/token.png', priceNow: 39, priceOld: 59, sold: 1423, left: 501, tags: ['48小时发货'], cat: 'clothes' },

      { id: 'p13', title: '小学数学一对一辅导 30 天包', img: '/assets/token.png', priceNow: 599, priceOld: 799, sold: 128, left: 12, tags: ['正品发票','48小时发货'], cat: 'tutor' },
      { id: 'p14', title: '初中语文名师精讲课 10 节', img: '/assets/token.png', priceNow: 299, priceOld: 399, sold: 214, left: 41, tags: ['5元福利券'], cat: 'tutor' },
      { id: 'p15', title: '高中物理同步训练（含答疑）', img: '/assets/token.png', priceNow: 399, priceOld: 499, sold: 76, left: 7, tags: ['正品发票'], cat: 'tutor' },
      { id: 'p16', title: '英语四六级冲刺营（高校生）', img: '/assets/token.png', priceNow: 499, priceOld: 599, sold: 188, left: 29, tags: ['48小时发货'], cat: 'tutor' }
    ],
    displayGoods: [],
    tagScaleMap: {},
    // 新增：分类到 cat_id 映射（中文需求对应）
    pddCatMap: {
      clothes: [14933, 14966],      // 童装童鞋
      english: [16072, 15618],      // 育儿书籍
      tutor: [8790],                // 学科辅导
      toys: [15083]                 // 益智玩具
    },
    // 新增：拼多多商品缓存，按类目分页（每 50 条为一页）
    pddCache: {
      clothes: { items: [], loadedChunks: 0, offsets: { 14933: 0, 14966: 0 }, loading: false },
      english: { items: [], loadedChunks: 0, offsets: { 16072: 0, 15618: 0 }, loading: false },
      tutor: { items: [], loadedChunks: 0, offset: 0, loading: false },
      toys: { items: [], loadedChunks: 0, offset: 0, loading: false }
    },
    lastPddSearchId: ''
  },
  onLoad() {
    if (!wx.cloud) {
      wx.showToast({ title: '请启用云开发', icon: 'none' });
    }
    this.applyFilter('clothes');
    console.log('[shop] init displayGoods length:', (this.data.displayGoods || []).length);
    setTimeout(() => this.measureAllTagRows(), 50);
    if (this.getTabBar) {
      const tb = this.getTabBar();
      if (tb && typeof tb.setData === 'function') tb.setData({ selected: 2 });
    }
    // 修改：首次加载童装童鞋的前 50 条
    this.ensurePddFirstChunkIfNeeded('clothes');
  },
  onShow() {
    if (this.getTabBar) {
      const tb = this.getTabBar();
      if (tb && typeof tb.setData === 'function') tb.setData({ selected: 2 });
    }
  },
  onCategoryTap(e) {
    const id = e.currentTarget.dataset.id;
    this.applyFilter(id);
    // 修改：任意分类都尝试加载拼多多商品（按映射）
    this.ensurePddFirstChunkIfNeeded(id);
    // 类目切换后重新测量
    setTimeout(() => this.measureAllTagRows(), 50);
  },
  applyFilter(cat) {
    const list = this.data.goods.filter(g => g.cat === cat);
    this.setData({ activeCategory: cat, displayGoods: list, tagScaleMap: {} });
  },
  // 从后端接口拉取童装童鞋推荐
  fetchPddGoods() {
    const that = this;
    const cat_id = 14933;
    const channel_type = 6;
    const limit = 20;
    if (!wx.cloud || !wx.cloud.callFunction) {
      wx.showToast({ title: '云能力不可用，请升级基础库', icon: 'none' });
      return;
    }
    console.log('[shop] calling cloud function pddRecommend with:', { cat_id, channel_type, limit });
    wx.cloud.callFunction({
      name: 'pddRecommend',
      data: { cat_id, channel_type, limit },
    }).then(res => {
      const data = res && res.result ? res.result : {};
      if (typeof data.code === 'number' && data.code !== 200) {
        wx.showToast({ title: data.message || '加载失败', icon: 'none' });
        return;
      }
      const goods = Array.isArray(data.list) ? data.list : (data.goods_list || []);
      if (!goods.length) {
        wx.showToast({ title: '暂无推荐商品', icon: 'none' });
        // 保留当前的本地模拟商品，不覆盖 displayGoods
        return;
      }
      const mapped = goods.map((g, idx) => {
        const rawImg = (typeof g.goods_image_url === 'string') ? g.goods_image_url : '';
        const imgSafe = rawImg && rawImg.startsWith('http://')
          ? `https://images.weserv.nl/?url=${encodeURIComponent(rawImg.replace(/^https?:\/\//, ''))}`
          : (rawImg || '/assets/token.png');
        return {
          id: String(g.goods_id || g.goods_sign || idx),
          goods_id: g.goods_id,
          goods_sign: g.goods_sign,
          title: g.goods_name || g.goods_desc || '-',
          img: imgSafe,
          priceNow: (typeof g.min_group_price === 'number') ? Math.round(g.min_group_price) / 100 : 0,
          priceOld: (typeof g.min_normal_price === 'number') ? Math.round(g.min_normal_price) / 100 : undefined,
          salesTip: g.sales_tip || '',
          tags: Array.isArray(g.unified_tags) ? g.unified_tags : [],
          cat: 'clothes'
        };
      });
      console.log('[shop] cloud mapped goods length:', mapped.length);
      const searchId = data.search_id || null;
      console.log('[shop] pdd search_id:', searchId);
      // 仅在有推荐数据时覆盖显示列表并重测标签行
      that.setData({ activeCategory: 'clothes', displayGoods: mapped, tagScaleMap: {}, lastPddSearchId: searchId });
      setTimeout(() => that.measureAllTagRows(), 50);
    }).catch(err => {
      wx.showToast({ title: '推荐商品加载失败', icon: 'none' });
      console.warn('Cloud pddRecommend failed:', err);
    });
  },
  measureAllTagRows() {
    const query = wx.createSelectorQuery();
    // 仅测量当前展示的卡片
    (this.data.displayGoods || []).forEach(item => {
      query.select(`#tagsbox-${item.id}`).boundingClientRect();
      query.select(`#tagrow-${item.id}`).boundingClientRect();
    });
    query.exec(res => {
      if (!res || !res.length) return;
      const newMap = { ...this.data.tagScaleMap };
      // res 成对返回：容器、行
      for (let i = 0; i < res.length; i += 2) {
        const box = res[i];
        const row = res[i+1];
        if (!box || !row) continue;
        const id = (this.data.displayGoods[Math.floor(i/2)] || {}).id;
        if (!id) continue;
        // 当行宽大于容器宽度时，按照比例缩小
        if (row.width > box.width && box.width > 0) {
          const scale = Math.max(0.6, Math.min(1, box.width / row.width));
          newMap[id] = Number(scale.toFixed(3));
        } else {
          newMap[id] = 1;
        }
      }
      this.setData({ tagScaleMap: newMap });
    });
  },
  onCardTap(e) {
    const id = e.currentTarget.dataset.id;
    const item = this.data.displayGoods.find(g => g.id === id) || this.data.goods.find(g => g.id === id);
    if (!item) return;
    if (!item.goods_sign) {
      wx.showToast({ title: '模拟商品不可跳转', icon: 'none' });
      return;
    }
    const search_id = this.data.lastPddSearchId || '';
    console.log('[shop] onCardTap -> pddGenPromotionUrl', { goods_sign: item.goods_sign, search_id });
    wx.cloud.callFunction({
      name: 'pddGenPromotionUrl',
      data: { goods_sign: item.goods_sign, search_id },
    }).then(res => {
      const r = res && res.result ? res.result : {};
      console.log('[shop] pddGenPromotionUrl raw_response:', r.raw_response);
      console.log('[shop] pddGenPromotionUrl raw_text:', r.raw_text);
      // 新增：回显请求参数与报文预览，便于确认 PID 和签名
      console.log('[shop] pddGenPromotionUrl request_params:', r.request_params);
      console.log('[shop] pddGenPromotionUrl request_body_preview:', r.request_body_preview);
      if (r.code === 200) {
        const info = r.we_app_info;
        if (info && info.app_id && info.page_path) {
          wx.navigateToMiniProgram({
            appId: info.app_id,
            path: info.page_path,
            envVersion: 'release',
            success: () => {},
            fail: (err) => {
              wx.showToast({ title: '跳转失败', icon: 'none' });
              console.warn('[shop] navigateToMiniProgram fail:', err);
            }
          });
          return;
        }
      }
      wx.showToast({ title: '该商品暂不支持小程序跳转', icon: 'none' });
    }).catch(err => {
      wx.showToast({ title: '转链失败', icon: 'none' });
      console.warn('[shop] pddGenPromotionUrl failed:', err);
    });
  },
  onBuyTap(e) {
    const id = e.currentTarget.dataset.id;
    const item = this.data.displayGoods.find(g => g.id === id) || this.data.goods.find(g => g.id === id);
    if (!item) return;
    wx.showToast({ title: '跳转购买（模拟）', icon: 'none' });
  },
  // 新增：数组洗牌
  shuffleArray(arr) {
    const a = (arr || []).slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  },
  // 新增：两组商品随机且均衡交错
  interleaveBalanced(a, b) {
    const A = this.shuffleArray(a || []);
    const B = this.shuffleArray(b || []);
    let startWithA = Math.random() < 0.5;
    const out = [];
    let i = 0, j = 0;
    while (i < A.length || j < B.length) {
      if ((startWithA && i < A.length) || j >= B.length) {
        out.push(A[i++]);
        startWithA = !startWithA;
      } else if ((!startWithA && j < B.length) || i >= A.length) {
        out.push(B[j++]);
        startWithA = !startWithA;
      }
    }
    return out;
  },
  // 新增：云返回商品映射到前端卡片结构
  mapCloudGoods(goods, catKey) {
    const mapped = (goods || []).map((g, idx) => {
      const rawImg = (typeof g.goods_image_url === 'string') ? g.goods_image_url : '';
      const imgSafe = rawImg && rawImg.startsWith('http://')
        ? `https://images.weserv.nl/?url=${encodeURIComponent(rawImg.replace(/^https?:\/\//, ''))}`
        : (rawImg || '/assets/token.png');
      return {
        id: String(g.goods_id || g.goods_sign || idx),
        goods_id: g.goods_id,
        goods_sign: g.goods_sign,
        title: g.goods_name || g.goods_desc || '-',
        img: imgSafe,
        priceNow: (typeof g.min_group_price === 'number') ? Math.round(g.min_group_price) / 100 : 0,
        priceOld: (typeof g.min_normal_price === 'number') ? Math.round(g.min_normal_price) / 100 : undefined,
        salesTip: g.sales_tip || '',
        tags: Array.isArray(g.unified_tags) ? g.unified_tags : [],
        cat: catKey
      };
    });
    return mapped;
  },
  // 新增：首次加载当前分类的前 50 条
  ensurePddFirstChunkIfNeeded(catKey) {
    const ids = this.data.pddCatMap[catKey];
    if (!ids) return;
    const cache = this.data.pddCache[catKey];
    if (cache && cache.loadedChunks > 0) {
      // 已有缓存，直接展示
      this.setData({ activeCategory: catKey, displayGoods: cache.items.slice(0), tagScaleMap: {} });
      setTimeout(() => this.measureAllTagRows(), 50);
      return;
    }
    // 拉取首个分页
    this.loadMorePddChunk(catKey);
  },
  // 新增：加载下一页（50 条），并更新缓存与展示
  loadMorePddChunk(catKey) {
    const ids = this.data.pddCatMap[catKey];
    if (!ids) return;
    const chunkSize = 50;
    const that = this;
    const cache = this.data.pddCache[catKey] || {};
    if (cache.loading) return;
    cache.loading = true;
    this.setData({ [`pddCache.${catKey}.loading`]: true });

    if (ids.length === 2) {
      const limitEach = 50; // 单个 cat_id 固定 50 条（双类目合计 100 条）
      const [idA, idB] = ids;
      const offA = cache.offsets[idA] || 0;
      const offB = cache.offsets[idB] || 0;
      console.log('[shop] load dual-cat chunk', { catKey, idA, offA, idB, offB, limitEach });
      Promise.all([
        wx.cloud.callFunction({ name: 'pddRecommend', data: { cat_id: idA, channel_type: 6, limit: limitEach, offset: offA } }),
        wx.cloud.callFunction({ name: 'pddRecommend', data: { cat_id: idB, channel_type: 6, limit: limitEach, offset: offB } })
      ]).then(([resA, resB]) => {
        const rA = (resA && resA.result) ? resA.result : { list: [] };
        const rB = (resB && resB.result) ? resB.result : { list: [] };
        const listA = Array.isArray(rA.list) ? rA.list : [];
        const listB = Array.isArray(rB.list) ? rB.list : [];
        const mappedA = that.mapCloudGoods(listA, catKey);
        const mappedB = that.mapCloudGoods(listB, catKey);
        const mixed = that.interleaveBalanced(mappedA, mappedB);
        const newItems = (cache.items || []).concat(mixed);
        const newOffsets = { ...cache.offsets, [idA]: offA + limitEach, [idB]: offB + limitEach };
        const newChunks = (cache.loadedChunks || 0) + 1;
        const searchId = rA.search_id || rB.search_id || that.data.lastPddSearchId || '';
        that.setData({
          [`pddCache.${catKey}.items`]: newItems,
          [`pddCache.${catKey}.offsets`]: newOffsets,
          [`pddCache.${catKey}.loadedChunks`]: newChunks,
          [`pddCache.${catKey}.loading`]: false,
          activeCategory: catKey,
          displayGoods: newItems.slice(0),
          tagScaleMap: {},
          lastPddSearchId: searchId
        });
        setTimeout(() => that.measureAllTagRows(), 50);
      }).catch(err => {
        console.warn('[shop] load dual-cat chunk failed', err);
        that.setData({ [`pddCache.${catKey}.loading`]: false });
        wx.showToast({ title: '商品加载失败', icon: 'none' });
      });
    } else {
      const cat_id = ids[0];
      const offset = cache.offset || 0;
      console.log('[shop] load single-cat chunk', { catKey, cat_id, offset, limit: chunkSize });
      wx.cloud.callFunction({ name: 'pddRecommend', data: { cat_id, channel_type: 6, limit: chunkSize, offset } })
        .then(res => {
          const data = res && res.result ? res.result : {};
          if (typeof data.code === 'number' && data.code !== 200) {
            wx.showToast({ title: data.message || '加载失败', icon: 'none' });
            that.setData({ [`pddCache.${catKey}.loading`]: false });
            return;
          }
          const goods = Array.isArray(data.list) ? data.list : [];
          const mapped = that.mapCloudGoods(goods, catKey);
          const newItems = (cache.items || []).concat(mapped);
          const newOffset = (cache.offset || 0) + chunkSize;
          const newChunks = (cache.loadedChunks || 0) + 1;
          const searchId = data.search_id || that.data.lastPddSearchId || '';
          that.setData({
            [`pddCache.${catKey}.items`]: newItems,
            [`pddCache.${catKey}.offset`]: newOffset,
            [`pddCache.${catKey}.loadedChunks`]: newChunks,
            [`pddCache.${catKey}.loading`]: false,
            activeCategory: catKey,
            displayGoods: newItems.slice(0),
            tagScaleMap: {},
            lastPddSearchId: searchId
          });
          setTimeout(() => that.measureAllTagRows(), 50);
        }).catch(err => {
          console.warn('[shop] load single-cat chunk failed', err);
          that.setData({ [`pddCache.${catKey}.loading`]: false });
          wx.showToast({ title: '商品加载失败', icon: 'none' });
        });
    }
  },
  // 新增：触底加载下一页
  onReachBottom() {
    const catKey = this.data.activeCategory;
    const cache = this.data.pddCache[catKey];
    if (!cache) return;
    const ids = this.data.pddCatMap[catKey] || [];
    const perChunk = (ids.length === 2) ? 100 : 50; // 双类目每页合计 100，单类目每页 50
    const loaded = (cache.loadedChunks || 0) * perChunk;
    const hasMore = (cache.items || []).length >= loaded; // 达到当前分页边界则继续拉取
    if (hasMore) {
      this.loadMorePddChunk(catKey);
    }
  }
});