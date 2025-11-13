Page({
  data: {
    activeCategory: 'english',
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
    displayGoods: [], loadingCategory: "",
    tagScaleMap: {},
    // 新增：分类到 cat_id 映射（中文需求对应）
    pddCatMap: {
      clothes: [14933, 14966],      // 童装童鞋
      english: [16072, 15618],      // 育儿书籍
      tutor: [8790],                // 学科辅导
      toys: [15083]                 // 益智玩具
    },
    // 改造：仅读取缓存，前端分页（每页30）
    pddCache: {
      clothes: { fullItems: [], promoMap: {}, loadedCount: 0, loading: false },
      english: { fullItems: [], promoMap: {}, loadedCount: 0, loading: false },
      tutor: { fullItems: [], promoMap: {}, loadedCount: 0, loading: false },
      toys: { fullItems: [], promoMap: {}, loadedCount: 0, loading: false }
    },
    lastPddSearchId: ''
  },
  onLoad() {
    if (!wx.cloud) {
      wx.showToast({ title: '请启用云开发', icon: 'none' });
    }
    this.applyFilter('english');
    console.log('[shop] init displayGoods length:', (this.data.displayGoods || []).length);
    setTimeout(() => this.measureAllTagRows(), 50);
    if (this.getTabBar) {
      const tb = this.getTabBar();
      if (tb && typeof tb.setData === 'function') tb.setData({ selected: 2 });
    }
    // 修改：首次仅加载当前分类（育儿书籍），一次只加载前30条
    this.ensureCacheLoadIfNeeded('english');
  },
  onShow() {
    if (this.getTabBar) {
      const tb = this.getTabBar();
      if (tb && typeof tb.setData === 'function') tb.setData({ selected: 2 });
    }
  },
  // 新增：根据缓存应用过滤与排序（page_path > web_view > 其他链接），并在无可跳转时回退到原始列表
  applyFilter(cat) {
    const cache = (this.data.pddCache || {})[cat] || {};
    const all = cache.fullItems || [];
    const promoMap = cache.promoMap || {};
    const loaded = cache.loadedCount || 0;
    const withPagePath = [];
    const withWebView = [];
    const withLink = [];
    for (const it of all) {
      const gs = it.goods_sign;
      const promo = promoMap[gs] || null;
      const info = promo ? promo.we_app_info : null;
      const pagePathOK = info && info.app_id && info.page_path;
      const webViewOK = promo && promo.we_app_web_view_url;
      const linkOK = promo && (promo.weixin_short_link || promo.schema_url);
      if (pagePathOK) withPagePath.push(it);
      else if (webViewOK) withWebView.push(it);
      else if (linkOK) withLink.push(it);
    }
    let ordered = withPagePath.concat(withWebView).concat(withLink);
    if (!ordered.length) ordered = all.slice();
    const count = loaded;
    const list = ordered.slice(0, count);
    // 若 loaded 为 0 则不展示；若过滤后为空但有数据则回退原始列表（最多30条）
    if (list.length === 0 && all.length > 0 && count > 0) {
      this.setData({ activeCategory: cat, displayGoods: all.slice(0, count), tagScaleMap: {} });
    } else {
      this.setData({ activeCategory: cat, displayGoods: list, tagScaleMap: {} });
    }
  },
  onCategoryTap(e) {
    const id = e.currentTarget.dataset.id;
    this.applyFilter(id);
    // 修改：任意分类都按需懒加载缓存（不触发拼多多接口）
    this.ensureCacheLoadIfNeeded(id);
    // 类目切换后重新测量
    setTimeout(() => this.measureAllTagRows(), 50);
  },
  measureAllTagRows() {
    const query = wx.createSelectorQuery().in(this);
    (this.data.displayGoods || []).forEach(item => {
      query.select(`#tagsbox-${item.id}`).boundingClientRect();
      query.select(`#tagrow-${item.id}`).boundingClientRect();
    });
    query.exec(res => {
      if (!res || !res.length) return;
      const newMap = { ...this.data.tagScaleMap };
      for (let i = 0; i < res.length; i += 2) {
        const box = res[i];
        const row = res[i+1];
        if (!box || !row) continue;
        const id = (this.data.displayGoods[Math.floor(i/2)] || {}).id;
        if (!id) continue;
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

  // 映射云端缓存商品为前端渲染结构（仅字段适配，无均衡交错）
  mapCloudGoods(items, catKey) {
    const list = Array.isArray(items) ? items : [];
    return list.map(it => {
      // 构建卡片 id：仅使用 goods_sign，避免回退到 goods_id
      const idRaw = it.goods_sign || Math.random().toString(36).slice(2);
      const id = typeof idRaw === 'string' ? idRaw : String(idRaw);
      const rawImg = it.goods_image_url || it.image_url || it.goods_thumb_url || it.thumb_url || it.img || '';
      const img = typeof rawImg === 'string' ? rawImg.replace(/^https?:\/\//, 'https://') : '/assets/token.png';
      const title = it.goods_name || it.title || '宝贝好物';

      let priceNow = (it.min_group_price !== undefined ? it.min_group_price : (it.price !== undefined ? it.price : (it.min_price !== undefined ? it.min_price : 0)));
      let priceOld = (it.min_normal_price !== undefined ? it.min_normal_price : (it.price_old !== undefined ? it.price_old : priceNow));
      // 价格单位为分时转为元（一般拼多多为分）
      if (priceNow >= 1000) priceNow = Math.round(priceNow / 100);
      if (priceOld >= 1000) priceOld = Math.round(priceOld / 100);

      const soldTip = it.sales_tip || it.sales || '';
      let sold = (it.sold_quantity !== undefined ? it.sold_quantity : (it.sales_quantity !== undefined ? it.sales_quantity : 0));
      if (!sold && typeof soldTip === 'string') {
        const m = soldTip.match(/([\d\.]+)\s*万/);
        if (m) {
          sold = Math.round(parseFloat(m[1]) * 10000);
        } else {
          const n = soldTip.replace(/[^\d]/g, '');
          sold = parseInt(n || '0', 10);
        }
      }

      const tags = [];
      if (it.has_invoice) tags.push('正品发票');
      if (it.delivery_48h || it.ships_in_48h) tags.push('48小时发货');
      if (it.coupon_discount || it.has_coupon) tags.push('福利券');

      return {
        id,
        goods_sign: it.goods_sign,
        title,
        img,
        priceNow,
        priceOld,
        sold,
        salesTip: soldTip,
        left: (it.quantity_remain !== undefined ? it.quantity_remain : (it.quantity !== undefined ? it.quantity : 0)),
        tags,
        cat: catKey
      };
    });
  },

  // 新增：仅读取缓存的懒加载（首次进入当前分类加载），分页每次30条
  ensureCacheLoadIfNeeded(catKey) {
    const ids = this.data.pddCatMap[catKey];
    if (!ids) return;
    const cache = this.data.pddCache[catKey] || {};
    if ((cache.fullItems || []).length > 0) {
      // 已有缓存：若未设置loadedCount，则默认展示前30条
      const loaded = cache.loadedCount && cache.loadedCount > 0 ? cache.loadedCount : Math.min(30, cache.fullItems.length);
      // 按跳转能力过滤与排序后再赋值 displayGoods（page_path > web_view > 其他可用链接）
      const promoMap = cache.promoMap || {};
      const all = cache.fullItems || [];
      const withPagePath = [];
      const withWebView = [];
      const withLink = [];
      for (const it of all) {
        const gs = it.goods_sign;
        const promo = promoMap[gs] || null;
        const info = promo ? promo.we_app_info : null;
        const pagePathOK = info && info.app_id && info.page_path;
        const webViewOK = promo && promo.we_app_web_view_url;
        const linkOK = promo && (promo.weixin_short_link || promo.schema_url);
        if (pagePathOK) withPagePath.push(it);
        else if (webViewOK) withWebView.push(it);
        else if (linkOK) withLink.push(it);
      }
      let ordered = withPagePath.concat(withWebView).concat(withLink);
      if (!ordered.length) ordered = all.slice();
      this.setData({
        activeCategory: catKey,
        displayGoods: ordered.slice(0, loaded),
        [`pddCache.${catKey}.loadedCount`]: loaded,
        tagScaleMap: {}
      });
      setTimeout(() => this.measureAllTagRows(), 50);
      return;
    }
    if (cache.loading) return;
    this.setData({ [`pddCache.${catKey}.loading`]: true, loadingCategory: catKey });
    // 仅调用 getPddCache 读取数据库缓存与转链映射
    wx.cloud.callFunction({
      name: 'getPddCache',
      data: { cat_ids: ids, include_promo_map: true }
    }).then(res => {
      const out = res && res.result ? res.result : {};
      const items = Array.isArray(out.merged_items) ? out.merged_items : [];
      const promoMap = out.promo_map || {};
      const mapped = this.mapCloudGoods(items, catKey);
      const initial = Math.min(30, mapped.length);
      // 初始展示也按跳转能力过滤（page_path > web_view > 其他可用链接）
      const withPagePath = [];
      const withWebView = [];
      const withLink = [];
      for (const it of mapped) {
        const gs = it.goods_sign;
        const promo = promoMap[gs] || null;
        const info = promo ? promo.we_app_info : null;
        const pagePathOK = info && info.app_id && info.page_path;
        const webViewOK = promo && promo.we_app_web_view_url;
        const linkOK = promo && (promo.weixin_short_link || promo.schema_url);
        if (pagePathOK) withPagePath.push(it);
        else if (webViewOK) withWebView.push(it);
        else if (linkOK) withLink.push(it);
      }
      let ordered = withPagePath.concat(withWebView).concat(withLink);
       if (!ordered.length) ordered = mapped.slice();
       const initialDisplay = ordered.slice(0, initial);
       this.setData({
         [`pddCache.${catKey}.fullItems`]: mapped,
         [`pddCache.${catKey}.promoMap`]: promoMap,
         [`pddCache.${catKey}.loadedCount`]: initial,
         [`pddCache.${catKey}.loading`]: false,
         activeCategory: catKey,
         displayGoods: initialDisplay,
         loadingCategory: ''
       });
      if (initialDisplay.length === 0) {
        wx.showToast({ title: '暂无数据', icon: 'none' });
      }
      setTimeout(() => this.measureAllTagRows(), 50);
    }).catch(err => {
      console.warn('[shop] getPddCache failed', err);
      this.setData({ [`pddCache.${catKey}.loading`]: false, loadingCategory: '' });
      wx.showToast({ title: '商品缓存读取失败', icon: 'none' });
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
    // 仅使用缓存的转链信息进行跳转，严禁实时转链
    const catKey = this.data.activeCategory;
    const promoMap = ((this.data.pddCache[catKey] || {}).promoMap) || {};
    const gs = item.goods_sign;
    const promo = promoMap[gs];
    const info = promo ? promo.we_app_info : null;
    const webViewUrl = promo ? promo.we_app_web_view_url : '';
    const link = promo ? (promo.weixin_short_link || promo.schema_url || webViewUrl || '') : '';
    console.log('[shop] card_tap', {
      goods_sign: gs,
      promo_link: link || '(none)',
      app_id: info && info.app_id,
      page_path: info && info.page_path,
      we_app_web_view_url: webViewUrl || '(none)',
      promo_status: promo && promo.status
    });
    if (promo && promo.status === 'ok') {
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
      } else if (webViewUrl) {
        // 使用内置 web-view 容器打开 we_app_web_view_url
        wx.navigateTo({
          url: '/subpackages/pkg/pages/webview/webview?url=' + encodeURIComponent(webViewUrl),
          fail: (err) => {
            wx.showToast({ title: '跳转失败', icon: 'none' });
            console.warn('[shop] navigateTo webview fail:', err);
          }
        });
        return;
      }
    }
    wx.showToast({ title: '该商品暂不支持小程序跳转', icon: 'none' });
  },
  onBuyTap(e) {
    const id = e.currentTarget.dataset.id;
    const item = this.data.displayGoods.find(g => g.id === id) || this.data.goods.find(g => g.id === id);
    if (!item) return;
    wx.showToast({ title: '跳转购买（模拟）', icon: 'none' });
  },

  // 新增：首次加载当前分类的前 50 条
  ensurePddFirstChunkIfNeeded(catKey) {
    // 兼容旧调用：改为走缓存懒加载
    this.ensureCacheLoadIfNeeded(catKey);
  },
  // 新增：加载下一页（50 条），并更新缓存与展示
  loadMorePddChunk(catKey) {
    // 仅本地分页扩展，每次+30，不触发任何外部请求
    const cache = this.data.pddCache[catKey];
    if (!cache) return;
    const all = cache.fullItems || [];
    // 过滤与排序保持一致（page_path > web_view > 其他可用链接），若为空则回退原始列表
    const promoMap = cache.promoMap || {};
    const withPagePath = [];
    const withWebView = [];
    const withLink = [];
    for (const it of all) {
      const gs = it.goods_sign;
      const promo = promoMap[gs] || null;
      const info = promo ? promo.we_app_info : null;
      const pagePathOK = info && info.app_id && info.page_path;
      const webViewOK = promo && promo.we_app_web_view_url;
      const linkOK = promo && (promo.weixin_short_link || promo.schema_url);
      if (pagePathOK) withPagePath.push(it);
      else if (webViewOK) withWebView.push(it);
      else if (linkOK) withLink.push(it);
    }
    let ordered = withPagePath.concat(withWebView).concat(withLink);
    if (!ordered.length) ordered = all.slice();
    const cur = cache.loadedCount || 0;
    const next = Math.min(cur + 30, ordered.length);
    if (next > cur) {
      this.setData({
        [`pddCache.${catKey}.loadedCount`]: next,
        displayGoods: ordered.slice(0, next),
        tagScaleMap: {}
      });
      setTimeout(() => this.measureAllTagRows(), 50);
    }
  },
  onReachBottom() {
    const catKey = this.data.activeCategory;
    const cache = this.data.pddCache[catKey];
    if (!cache) return;
    const promoMap = cache.promoMap || {};
    const all = cache.fullItems || [];
    // 与 applyFilter 一致的过滤与排序：page_path > we_app_web_view_url > 其他可用链接
    const withPagePath = [];
    const withWebView = [];
    const withLink = [];
    for (const it of all) {
      const gs = it.goods_sign;
      const promo = promoMap[gs] || null;
      const info = promo ? promo.we_app_info : null;
      const pagePathOK = info && info.app_id && info.page_path;
      const webViewOK = promo && promo.we_app_web_view_url;
      const linkOK = promo && (promo.weixin_short_link || promo.schema_url);
      if (pagePathOK) withPagePath.push(it);
      else if (webViewOK) withWebView.push(it);
      else if (linkOK) withLink.push(it);
    }
    let ordered = withPagePath.concat(withWebView).concat(withLink);
    if (!ordered.length) ordered = all.slice();
    const cur = cache.loadedCount || 0;
    const next = Math.min(cur + 30, ordered.length);
    if (next > cur) {
      this.setData({
        [`pddCache.${catKey}.loadedCount`]: next,
        displayGoods: ordered.slice(0, next),
        tagScaleMap: {}
      });
      setTimeout(() => this.measureAllTagRows(), 50);
    }
  }
});