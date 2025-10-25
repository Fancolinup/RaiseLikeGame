/**
 * RaiseLikeGame 任务设置（JS 可直接用于开发）
 * 规范：按照年龄阶段 -> 任务大类 -> 具体任务 的层级组织；惩罚大类仅包含惩罚行为与扣除代币数。
 * 代币统一使用整数，奖励为正，惩罚为负。
 */

module.exports = {
  stages: [
    {
      id: "toddler",
      name: "幼儿阶段",
      ageRange: "2-5",
      categories: [
        {
          id: "brave",
          title: "我很勇敢",
          tasks: [
            { name: "主动打招呼", condition: "每天主动问好≥2次（家人或老师）", token: 2 },
            { name: "主动举手回答", condition: "幼儿园课堂中主动举手发言", token: 3 },
            { name: "独自入睡", condition: "当天无哭闹独自入睡", token: 3 },
            { name: "主动表演节目", condition: "主动在家或幼儿园展示才艺", token: 3 },
            { name: "接受失败", condition: "玩游戏/比赛输掉后无哭闹", token: 2 },
            { name: "尝试新食物", condition: "吃下以前不喜欢的食物", token: 2 }
          ]
        },
        {
          id: "selfcare",
          title: "我会照顾自己",
          tasks: [
            { name: "自己穿衣", condition: "穿好衣服、鞋子不需家长帮忙", token: 2 },
            { name: "自己吃饭", condition: "独立吃完饭，不洒饭", token: 2 },
            { name: "主动刷牙洗脸", condition: "无提醒自行完成早晚卫生", token: 2 },
            { name: "上厕所独立完成", condition: "无需家长陪同", token: 2 },
            { name: "整理玩具", condition: "玩完后将玩具收回指定盒子", token: 2 },
            { name: "主动洗手", condition: "外出或如厕后自行洗手", token: 2 }
          ]
        },
        {
          id: "polite",
          title: "我懂礼貌",
          tasks: [
            { name: "说谢谢/请/对不起", condition: "一天内3次使用礼貌用语", token: 2 },
            { name: "不发脾气", condition: "一天无大哭、尖叫、摔东西", token: 3 },
            { name: "倾听别人说话", condition: "不打断别人说话3次", token: 2 },
            { name: "主动分享", condition: "主动和他人分享玩具或食物", token: 3 },
            { name: "遵守约定", condition: "承诺的事情当天全部完成", token: 3 }
          ]
        },
        {
          id: "study",
          title: "我爱学习",
          tasks: [
            { name: "读绘本", condition: "家长陪同完成一篇绘本", token: 2 },
            { name: "认识新单词/字母", condition: "每天学习2个以上新词", token: 2 },
            { name: "完成早教任务", condition: "涂色、拼图、数字练习1项", token: 2 },
            { name: "数数练习", condition: "正确从1数到20", token: 3 },
            { name: "讲故事", condition: "能连贯复述一个小故事", token: 3 }
          ]
        },
        {
          id: "kindness",
          title: "我有爱心",
          tasks: [
            { name: "主动帮忙", condition: "主动帮家长拿物品/收拾", token: 2 },
            { name: "关心家人", condition: "对家人说“你辛苦了”", token: 2 },
            { name: "拥抱表达爱", condition: "主动拥抱或表达喜欢", token: 2 },
            { name: "看望长辈", condition: "外出时表现有礼貌", token: 2 }
          ]
        },
        {
          id: "penalty",
          title: "惩罚机制",
          isPenalty: true,
          tasks: [
            { action: "说脏话、不文明语言", token: -3 },
            { action: "哭闹超过10分钟", token: -2 },
            { action: "打人、推人", token: -5 },
            { action: "拒绝完成任务", token: -3 },
            { action: "不吃饭或挑食严重", token: -2 }
          ]
        }
      ]
    },
    {
      id: "child",
      name: "少儿阶段",
      ageRange: "6-12",
      categories: [
        {
          id: "studyHabits",
          title: "我会学习（学习习惯）",
          tasks: [
            { name: "按时完成作业", condition: "无拖延，书写整洁", token: 3 },
            { name: "错题≤3处", condition: "一次作业错误不超过3处", token: 3 },
            { name: "主动预习", condition: "自主提前预习下一课", token: 4 },
            { name: "每日阅读", condition: "连续阅读≥20分钟", token: 3 },
            { name: "每周完成课外书1本", condition: "周日家长复述检查", token: 5 },
            { name: "背诵成功", condition: "背诵课文或英语单词不出错", token: 3 },
            { name: "主动复盘错误", condition: "主动订正作业或考试错误", token: 4 },
            { name: "自我提醒学习", condition: "无家长提醒主动开始学习", token: 5 }
          ]
        },
        {
          id: "lifeDiscipline",
          title: "我会生活（自理与纪律）",
          tasks: [
            { name: "整理房间", condition: "每天保持整洁（检查床铺、桌面）", token: 3 },
            { name: "主动洗碗/倒垃圾", condition: "每周≥3次", token: 3 },
            { name: "收拾书包", condition: "前一晚准备好次日物品", token: 2 },
            { name: "早睡早起", condition: "22点前睡，7点前起", token: 3 },
            { name: "坚持锻炼", condition: "户外活动≥20分钟", token: 3 },
            { name: "控制电子产品", condition: "使用电子设备≤30分钟", token: 3 },
            { name: "整理衣物", condition: "叠好衣服放整齐", token: 2 }
          ]
        },
        {
          id: "socialExpression",
          title: "我很勇敢（社交、表达）",
          tasks: [
            { name: "主动发言", condition: "课堂中至少发言1次", token: 3 },
            { name: "主动交朋友", condition: "主动与新同学交流", token: 2 },
            { name: "公开表演", condition: "在学校活动中表演节目", token: 5 },
            { name: "表达观点", condition: "能完整说出自己的看法", token: 3 },
            { name: "承担错误", condition: "承认错误并改正", token: 4 }
          ]
        },
        {
          id: "responsibility",
          title: "我有责任（家庭与集体）",
          tasks: [
            { name: "主动帮忙家务", condition: "每周3次以上主动完成", token: 3 },
            { name: "看护弟弟/妹妹", condition: "无安全问题", token: 3 },
            { name: "主动安慰他人", condition: "安慰情绪不佳的同学", token: 3 },
            { name: "守时", condition: "不迟到、守约", token: 3 },
            { name: "爱护物品", condition: "无丢失、损坏学习用品", token: 2 }
          ]
        },
        {
          id: "selfManagement",
          title: "我会管理自己（情绪与习惯）",
          tasks: [
            { name: "控制情绪", condition: "无发脾气1天", token: 3 },
            { name: "主动道歉", condition: "与家人/同学和解", token: 2 },
            { name: "坚持计划", condition: "连续完成3天计划表", token: 4 },
            { name: "积极沟通", condition: "说明自己需求而非生闷气", token: 3 },
            { name: "保持耐心", condition: "专注完成≥20分钟任务", token: 3 }
          ]
        },
        {
          id: "penalty",
          title: "惩罚机制",
          isPenalty: true,
          tasks: [
            { action: "不完成作业", token: -5 },
            { action: "顶撞家长或老师", token: -5 },
            { action: "撒谎", token: -5 },
            { action: "打人、骂人", token: -5 },
            { action: "使用电子设备超时", token: -3 },
            { action: "拖延任务三次以上", token: -3 },
            { action: "物品遗失", token: -2 },
            { action: "成绩明显下降（低于上次10分以上）", token: -5 }
          ]
        }
      ]
    }
  ]
};
