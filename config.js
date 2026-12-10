/*
 * schedule-monitor — 站点配置
 *
 * 超管口令只保存 SHA-256 哈希，不保存明文。
 * 修改超管口令：页面进入管理模式 → 设置 → 修改口令 → 生成哈希，
 * 然后把下面的 passwordHash 替换为新值并重新发布 config.js。
 * 部门管理员口令由“部门缩写 + suffix”推导，账号表见下方 deptAdmin。
 */
window.APP_CONFIG = {
  projectId: 'deep-earth-ai-pilot',
  // 兼容旧配置：实际标题以 title.js 的 window.PROJECT_TITLE 为准
  title: window.PROJECT_TITLE || '项目进度',
  logo: 'assets/logo.jpg',

  admin: {
    // 管理员口令的 SHA-256 哈希（不保存明文）
    passwordHash: 'e92627378027c10c0fa4689e11c7a8f3effc7851ce3e07d045a625e3ad43fc40',
    hiddenParam: 'admin',
    clickCount: 5,
    maxAttempts: 5,
    lockSeconds: 30
  },

  /*
   * 部门管理员账号。
   *
   * - 部门管理员入口：?admin=2
   * - 口令 = code + suffix，例如 科教处 = kjc@202704。
   * - code 必须唯一、全小写、只含字母和数字，并且对应的“部门”必须出现在
   *   departments.js 中；否则部门管理员登录会被禁用并提示配置错误。
   * - 修改部门名或缩写后，请同步修改本表并重新发布 config.js。
   * - 部门管理员只能编辑“责任部门有且仅有本部门”的任务；多部门任务只有超管能编辑。
   */
  deptAdmin: {
    suffix: '@202704',
    accounts: [
      { dept: '院数字化工作专班', code: 'yszhgzzb' },
      { dept: '办公室', code: 'bgs' },
      { dept: '规划处', code: 'ghc' },
      { dept: '科教处', code: 'kjc' },
      { dept: '财资处', code: 'czc' },
      { dept: '人事处', code: 'rsc' },
      { dept: '党群处', code: 'dqc' },
      { dept: '监察审计处', code: 'jcsjc' },
      { dept: '地调所', code: 'dds' },
      { dept: '地灾防治所', code: 'dzfzs' },
      { dept: '生态修复所', code: 'stxfs' },
      { dept: '城市所', code: 'css' },
      { dept: '矿产开发所', code: 'kckfs' },
      { dept: '矿业发展所', code: 'kyfzs' },
      { dept: '地矿所', code: 'dks' },
      { dept: '督查技术所', code: 'dcjss' },
      { dept: '省地质档案馆', code: 'sdzdag' },
      { dept: '省有色院', code: 'sysy' },
      { dept: '省三队', code: 'ssd' },
      { dept: '省七队', code: 'sqd' },
      { dept: '省二六二队', code: 'seled' },
      { dept: '省十一队', code: 'ssyd' },
      { dept: '省水文队', code: 'sswd' },
      { dept: '省海地队', code: 'shdd' },
      { dept: '衢州分院', code: 'qzfy' },
      { dept: '钱塘科技公司', code: 'qtkjgs' },
      { dept: '钱塘院', code: 'qty' }
    ]
  },

  github: {
    owner: '',
    repo: 'schedule-monitor',
    branch: 'main',
    path: 'data.js'
  },

  defaults: {
    zoom: 'week',
    view: 'gantt',
    group: 'phase'
  }
};