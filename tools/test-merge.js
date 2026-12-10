/*
 * schedule-monitor — 多管理员差异合并单元测试
 *
 * 运行：
 *   node tools/test-merge.js
 *
 * 不依赖浏览器；用 Node 加载 shared/parse.js、config.js、departments.js、
 * js/util.js、js/merge.js，构造基线/本地/线上三份数据做断言。
 */
'use strict';

var path = require('path');

function makeStorage() {
  var map = Object.create(null);
  return {
    getItem: function (key) { return key in map ? map[key] : null; },
    setItem: function (key, value) { map[key] = String(value); },
    removeItem: function (key) { delete map[key]; }
  };
}

global.window = {
  PROJECT_TITLE: '测试项目',
  ScheduleParser: require(path.join(__dirname, '..', 'shared', 'parse.js')),
  localStorage: makeStorage()
};
global.sessionStorage = makeStorage();
global.document = {};

require(path.join(__dirname, '..', 'config.js'));
require(path.join(__dirname, '..', 'departments.js'));
require(path.join(__dirname, '..', 'js', 'util.js'));
require(path.join(__dirname, '..', 'js', 'merge.js'));

var CS = window.CS;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function task(id, departments, extra) {
  return Object.assign({
    id: id,
    seq: 1,
    name: id,
    departments: [].concat(departments),
    owners: [],
    start: '2026-01-01',
    end: '2026-01-10',
    progress: 0,
    phase: '阶段A',
    note: ''
  }, extra || {});
}

function project(tasks, version) {
  return {
    meta: {
      projectId: 'test',
      title: '测试项目',
      logo: '',
      updatedAt: '2026-01-01T00:00:00.000Z',
      version: version || 1,
      publishNote: '',
      phaseOrder: ['阶段A']
    },
    tasks: tasks
  };
}

function find(plan, id) {
  return plan.merged.tasks.filter(function (item) { return item.id === id; })[0];
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/* 1. 部门范围：只应用本部门单部门任务的改动，保留其他部门与超管改动 */
(function () {
  var base = project([task('t1', '科教处'), task('t2', ['科教处', '地调所']), task('t3', '地调所')]);
  var local = clone(base);
  local.tasks[0].progress = 50;
  local.tasks[1].progress = 50; // 多部门任务，部门管理员不应发布
  local.tasks.push(task('t4', '科教处', { seq: 4 }));

  var latest = clone(base);
  latest.tasks[0].note = '线上备注';
  latest.tasks[1].progress = 80;
  latest.tasks[2].progress = 30;
  latest.tasks.push(task('t5', '地调所', { seq: 5 }));
  latest.meta.version = 2;

  var plan = CS.buildMergePlan(base, local, latest, { role: 'dept', dept: '科教处' }, '发布');
  assert(plan.conflicts.length === 0, '部门范围：不应有冲突');
  assert(find(plan, 't1').progress === 50, '部门范围：本部门进度应应用');
  assert(find(plan, 't1').note === '线上备注', '部门范围：线上备注应保留');
  assert(find(plan, 't2').progress === 80, '部门范围：多部门任务应保留线上值');
  assert(find(plan, 't3').progress === 30, '部门范围：其他部门任务应保留线上值');
  assert(!!find(plan, 't4'), '部门范围：本部门新增任务应加入');
  assert(!!find(plan, 't5'), '部门范围：线上新增任务应保留');
  assert(plan.merged.meta.version === 3, '部门范围：版本号应为线上 + 1');
})();

/* 2. 同字段冲突：保留线上值，本地值进入草稿 */
(function () {
  var base = project([task('t1', '科教处', { progress: 0 })]);
  var local = clone(base);
  local.tasks[0].progress = 50;
  var latest = clone(base);
  latest.tasks[0].progress = 80;

  var plan = CS.buildMergePlan(base, local, latest, { role: 'dept', dept: '科教处' }, '');
  assert(plan.conflicts.length === 1, '字段冲突：应有 1 条冲突');
  assert(plan.conflicts[0].field === 'progress', '字段冲突：应指向 progress');
  assert(find(plan, 't1').progress === 80, '字段冲突：应保留线上值');
  assert(plan.fieldOverrides.length === 1 && plan.fieldOverrides[0].value === 50,
    '字段冲突：本地值应进入草稿');
})();

/* 3. 线上变为多部门：部门管理员失去编辑权，本地修改不发布 */
(function () {
  var base = project([task('t1', '科教处', { progress: 0 })]);
  var local = clone(base);
  local.tasks[0].progress = 50;
  var latest = clone(base);
  latest.tasks[0].departments = ['科教处', '地调所'];

  var plan = CS.buildMergePlan(base, local, latest, { role: 'dept', dept: '科教处' }, '');
  assert(plan.conflicts.length === 1 && plan.conflicts[0].kind === 'hard',
    '失去编辑权：应为硬冲突');
  assert(find(plan, 't1').progress === 0, '失去编辑权：本地修改不应应用');
})();

/* 4. 删除冲突：线上已修改，删除暂缓并保留在草稿 */
(function () {
  var base = project([task('t1', '科教处', { progress: 0 })]);
  var local = project([]);
  var latest = clone(base);
  latest.tasks[0].note = '线上修改';

  var plan = CS.buildMergePlan(base, local, latest, { role: 'dept', dept: '科教处' }, '');
  assert(plan.conflicts.length === 1 && plan.conflicts[0].kind === 'soft',
    '删除冲突：应为软冲突');
  assert(plan.pendingDeletes.length === 1, '删除冲突：应保留待删除任务');
  assert(find(plan, 't1'), '删除冲突：线上任务应保留');
})();

/* 5. 超管范围：多部门任务也可合并 */
(function () {
  var base = project([task('t1', '科教处'), task('t2', ['科教处', '地调所'])]);
  var local = clone(base);
  local.tasks[1].progress = 60;
  var latest = clone(base);
  latest.tasks[1].note = '线上备注';

  var plan = CS.buildMergePlan(base, local, latest, { role: 'admin' }, '');
  assert(plan.conflicts.length === 0, '超管范围：不应有冲突');
  assert(find(plan, 't2').progress === 60 && find(plan, 't2').note === '线上备注',
    '超管范围：不同字段应同时合并');
})();

/* 6. 序列化 / 反序列化 */
(function () {
  var data = project([task('t1', '科教处')]);
  var text = CS.P.serializeProject(data);
  var parsed = CS.parseDataText(text);
  assert(parsed.tasks[0].id === 't1', '序列化：应能解析回项目数据');
})();

console.log('ALL MERGE TESTS PASSED');