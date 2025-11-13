Page({
  data: {
    src: ''
  },
  onLoad(options) {
    try {
      const url = decodeURIComponent(options.url || '');
      if (url) {
        this.setData({ src: url });
      } else {
        wx.showToast({ title: '链接无效', icon: 'none' });
      }
    } catch (e) {
      wx.showToast({ title: '链接解析失败', icon: 'none' });
    }
  }
});