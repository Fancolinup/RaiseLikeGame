Page({
  data: {
    title: "Raise Like Game",
    desc: "基础项目结构已初始化。遵循数据驱动与分包加载最佳实践。",
    items: [
      { id: 1, name: "示例项目项 A" },
      { id: 2, name: "示例项目项 B" }
    ]
  },
  onLoad() {
    this.setData({ desc: "基础项目结构已初始化（使用 setData 更新）。" });
  },
  handleNavigate() {
    wx.navigateTo({ url: "/subpackages/pkg/pages/detail/detail" });
  }
});
