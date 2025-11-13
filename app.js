App({
  onLaunch() {
    if (!wx.cloud) {
      console.warn('wx.cloud not available, please upgrade WeChat Base Library');
    } else {
      try {
        wx.cloud.init({ env: 'cloud1-0gtcqy0r70eb1964', traceUser: true });
        console.log('Cloud initialized with env: cloud1-0gtcqy0r70eb1964');
      } catch (e) {
        console.warn('Cloud init failed:', e);
      }
    }
    const logs = wx.getStorageSync("logs") || [];
    logs.unshift(Date.now());
    wx.setStorageSync("logs", logs);

    // 触发一次按频率的云端同步
    try {
      const backup = require('./services/backup.js');
      backup.syncToCloud().catch(() => {});
    } catch (e) {
      // ignore
    }
  },
  globalData: {
    theme: "light",
    // 后端基础地址（开发阶段保留，不再用于生产用户）
    apiBase: 'http://127.0.0.1:5175'
  }
});
