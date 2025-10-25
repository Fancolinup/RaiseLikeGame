Component({
  data: {
    selected: 0,
    list: [
      { pagePath: '/pages/tasks/tasks', text: '今日任务', iconPath: '/assets/checklist.png' },
      { pagePath: '/pages/rewards/rewards', text: '兑换奖励', iconPath: '/assets/trophy.png' },
      { pagePath: '/pages/shop/shop', text: '宝贝好物', iconPath: '/assets/store.jpeg' }
    ]
  },
  methods: {
    onTap(e) {
      const index = e.currentTarget.dataset.index;
      const item = this.data.list[index];
      wx.switchTab({ url: item.pagePath });
      this.setData({ selected: index });
    }
  }
});