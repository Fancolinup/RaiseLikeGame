/**
 * RaiseLikeGame 预设奖励配置
 * 结构：年龄阶段 -> 奖励列表；每个奖励包含 name / costToken / content / type。
 */

module.exports = {
  stages: [
    {
      id: "toddler",
      name: "幼儿阶段",
      ageRange: "2-5",
      rewards: [
        { name: "听新故事", costToken: 10, content: "家长讲新绘本故事", type: "陪伴型" },
        { name: "看动画15分钟", costToken: 15, content: "限时观看喜欢的动画", type: "娱乐型" },
        { name: "外出吃冰淇淋", costToken: 30, content: "一次小约会", type: "体验型" },
        { name: "周末亲子游戏", costToken: 40, content: "一小时亲子互动", type: "陪伴型" },
        { name: "新玩具", costToken: 60, content: "小积木、手工材料", type: "实物型" }
      ]
    },
    {
      id: "child",
      name: "少儿阶段",
      ageRange: "6-12",
      rewards: [
        { name: "看电视30分钟", costToken: 20, content: "自选节目", type: "娱乐型" },
        { name: "游戏时间20分钟", costToken: 25, content: "自控娱乐", type: "娱乐型" },
        { name: "喜欢的零食", costToken: 30, content: "选择一份零食", type: "实物型" },
        { name: "家庭观影夜", costToken: 80, content: "家庭一起看电影", type: "陪伴型" },
        { name: "室内游乐场一次", costToken: 150, content: "家庭出行", type: "体验型" },
        { name: "小玩具/新书", costToken: 200, content: "自选奖励", type: "实物型" },
        { name: "一日郊游", costToken: 400, content: "家庭短途旅行", type: "体验型" }
      ]
    }
  ]
};
