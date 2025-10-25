const tasksCfg = require('../../data/tasks.js');
const rewardsCfg = require('../../data/rewards.js');
const levels = require('../../data/levels_v2.js');

Page({
  data: { percent: 0 },
  onLoad() {
    // 真实加载：并行预加载配置与资源后按完成度更新进度
    const tasksPromise = Promise.resolve().then(() => require('../../data/tasks.js'));
    const rewardsPromise = Promise.resolve().then(() => require('../../data/rewards.js'));
    const levelsPromise = Promise.resolve().then(() => require('../../data/levels_v2.js'));

    const jobs = [tasksPromise, rewardsPromise, levelsPromise];
    const total = jobs.length;
    let finished = 0;

    jobs.forEach(p => {
      p.then(() => {
        finished += 1;
        const percent = Math.floor((finished / total) * 100);
        this.setData({ percent });
        if (finished === total) {
          // 所有资源完成，保证显示到100%
          this.setData({ percent: 100 });
          setTimeout(() => wx.switchTab({ url: '/pages/tasks/tasks' }), 150);
        }
      }).catch(err => {
        console.error('Loading job error:', err);
        // 即使失败也推进进度，避免卡死；可记录日志
        finished += 1;
        const percent = Math.floor((finished / total) * 100);
        this.setData({ percent });
        if (finished === total) {
          this.setData({ percent: 100 });
          setTimeout(() => wx.switchTab({ url: '/pages/tasks/tasks' }), 150);
        }
      });
    });
  }
});
