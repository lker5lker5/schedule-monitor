/* ============================================================
 * schedule-monitor — multi-admin merge publishing
 *
 * 纯静态站点没有服务端合并。多个管理员先后发布时，如果直接
 * 覆盖整份 data.js，后发布的人会把别人刚发布的改动冲掉。
 * 这里用“基线 / 本地 / 线上”三方比较做字段级合并：
 *
 *   - 线上没改的字段：应用本地修改；
 *   - 线上也改了同一字段：记为冲突，保留线上值；
 *   - 线上已删除 / 已变成多部门：本地修改不发布，并提示原因。
 *
 * 超管的合并范围是全部任务；部门管理员只处理本部门的单部门任务。
 * ============================================================ */
(function () {
  'use strict';

  var CS = window.CS;

  var TASK_FIELDS = ['seq', 'name', 'departments', 'owners', 'start', 'end', 'progress', 'phase', 'note'];
  var FIELD_LABELS = {
    seq: '序号',
    name: '工作任务',
    departments: '责任部门',
    owners: '责任人',
    start: '启动时间',
    end: '完成时间',
    progress: '进度',
    phase: '阶段',
    note: '备注',
    phaseOrder: '阶段顺序'
  };

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function same(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  function taskMap(tasks) {
    var map = Object.create(null);
    (tasks || []).forEach(function (task) {
      if (task && task.id) map[task.id] = task;
    });
    return map;
  }

  function isDeptScope(scope) {
    return !!(scope && scope.role === 'dept');
  }

  function isSingleDept(task, dept) {
    return CS.isSingleDeptTask(task, dept);
  }

  function addConflict(plan, task, field, reason, kind) {
    plan.conflicts.push({
      id: task && task.id || '',
      name: task && task.name || '',
      field: field || '',
      reason: reason,
      kind: kind || 'soft'
    });
  }

  function addFieldOverride(plan, task, field) {
    if (!task || !field) return;
    plan.fieldOverrides.push({
      id: task.id,
      field: field,
      value: clone(task[field])
    });
  }

  CS.buildMergePlan = function (baseProject, localProject, latestProject, scope, note) {
    scope = scope || { role: 'admin' };
    note = (note || '').trim();

    var base = baseProject || { meta: {}, tasks: [] };
    var local = localProject || { meta: {}, tasks: [] };
    var latest = latestProject || clone(base);

    var plan = {
      merged: null,
      conflicts: [],
      fieldOverrides: [],
      pendingDeletes: [],
      added: 0,
      updated: 0,
      deleted: 0
    };

    var mergedTasks = (latest.tasks || []).map(clone);
    var mergedMap = taskMap(mergedTasks);
    var baseMap = taskMap(base.tasks);
    var localMap = taskMap(local.tasks);

    /* ---------- 本地新增 ---------- */

    (local.tasks || []).forEach(function (localTask) {
      if (!localTask || !localTask.id) return;
      if (baseMap[localTask.id]) return;
      if (isDeptScope(scope) && !isSingleDept(localTask, scope.dept)) return;

      if (mergedMap[localTask.id]) {
        addConflict(plan, localTask, '', '任务 ID 与线上已有任务重复，未新增', 'hard');
        return;
      }

      var copy = clone(localTask);
      mergedTasks.push(copy);
      mergedMap[copy.id] = copy;
      plan.added++;
    });

    /* ---------- 本地修改 ---------- */

    (local.tasks || []).forEach(function (localTask) {
      if (!localTask || !localTask.id) return;
      var baseTask = baseMap[localTask.id];
      if (!baseTask) return; // 新增已在上面处理

      if (isDeptScope(scope) && !isSingleDept(localTask, scope.dept)) {
        if (isSingleDept(baseTask, scope.dept)) {
          addConflict(plan, localTask, '', '本地任务已不再归属本部门，修改未发布', 'hard');
        }
        return;
      }

      var changed = TASK_FIELDS.filter(function (field) {
        return !same(localTask[field], baseTask[field]);
      });
      if (!changed.length) return;

      var latestTask = mergedMap[localTask.id];
      if (!latestTask) {
        addConflict(plan, localTask, '', '线上已删除该任务，本地修改未发布', 'hard');
        return;
      }

      if (isDeptScope(scope) && !isSingleDept(latestTask, scope.dept)) {
        addConflict(plan, localTask, '', '任务已变为多部门或已不属于本部门，本地修改未发布', 'hard');
        return;
      }

      var applied = false;
      changed.forEach(function (field) {
        var remoteChanged = !same(latestTask[field], baseTask[field]);
        if (remoteChanged && !same(latestTask[field], localTask[field])) {
          addConflict(plan, localTask, field,
            '线上已修改' + (FIELD_LABELS[field] || field) + '，保留线上值', 'soft');
          addFieldOverride(plan, localTask, field);
          return;
        }
        latestTask[field] = clone(localTask[field]);
        applied = true;
      });

      if (applied) plan.updated++;
    });

    /* ---------- 本地删除 ---------- */

    Object.keys(baseMap).forEach(function (id) {
      var baseTask = baseMap[id];
      if (localMap[id]) return;
      if (isDeptScope(scope) && !isSingleDept(baseTask, scope.dept)) return;

      var latestTask = mergedMap[id];
      if (!latestTask) return; // 线上也已删除

      if (isDeptScope(scope) && !isSingleDept(latestTask, scope.dept)) {
        addConflict(plan, baseTask, '', '任务已变为多部门或已不属于本部门，删除未执行', 'hard');
        return;
      }

      var remoteChanged = TASK_FIELDS.some(function (field) {
        return !same(latestTask[field], baseTask[field]);
      });
      if (remoteChanged) {
        addConflict(plan, baseTask, '', '线上已修改该任务，删除未执行，已保留在草稿', 'soft');
        plan.pendingDeletes.push(id);
        return;
      }

      delete mergedMap[id];
      plan.deleted++;
    });

    mergedTasks = mergedTasks.filter(function (task) { return mergedMap[task.id]; });

    /* ---------- 全局阶段顺序（仅超管） ---------- */

    var mergedMeta = clone(latest.meta || {});
    var basePhases = (base.meta && base.meta.phaseOrder) || [];
    var localPhases = (local.meta && local.meta.phaseOrder) || [];
    var latestPhases = (latest.meta && latest.meta.phaseOrder) || [];

    if (!isDeptScope(scope) && !same(localPhases, basePhases)) {
      if (!same(latestPhases, basePhases) && !same(latestPhases, localPhases)) {
        addConflict(plan, { id: '', name: '阶段顺序' }, 'phaseOrder',
          '线上已修改阶段顺序，保留线上值', 'hard');
      } else {
        mergedMeta.phaseOrder = clone(localPhases);
      }
    }

    var phases = Array.isArray(mergedMeta.phaseOrder) ? mergedMeta.phaseOrder.slice() : [];
    mergedTasks.forEach(function (task) {
      if (task.phase && phases.indexOf(task.phase) === -1) phases.push(task.phase);
    });
    mergedMeta.phaseOrder = phases;

    mergedMeta.title = (local.meta && local.meta.title) || CS.TITLE || '项目进度';
    mergedMeta.updatedAt = new Date().toISOString();
    mergedMeta.version = (Number(mergedMeta.version) || 0) + 1;
    mergedMeta.publishNote = note;
    if (mergedMeta.projectId == null) {
      mergedMeta.projectId = (local.meta && local.meta.projectId) || 'default';
    }
    if (mergedMeta.logo == null) {
      mergedMeta.logo = (local.meta && local.meta.logo) || '';
    }

    plan.merged = { meta: mergedMeta, tasks: mergedTasks };

    /* 软冲突字段保留在本地草稿里，下次发布会以新基线重试。 */
    var seenOverride = Object.create(null);
    plan.fieldOverrides = plan.fieldOverrides.filter(function (o) {
      var key = o.id + '|' + o.field;
      if (seenOverride[key]) return false;
      seenOverride[key] = true;
      return true;
    });

    return plan;
  };

  CS.applyMergeResult = function (plan) {
    var state = CS.state;
    var merged = clone(plan.merged);

    state.published = clone(merged);
    state.base = clone(merged);

    var data = clone(merged);
    var byId = taskMap(data.tasks);

    plan.fieldOverrides.forEach(function (override) {
      var task = byId[override.id];
      if (task) task[override.field] = clone(override.value);
    });

    plan.pendingDeletes.forEach(function (id) {
      data.tasks = data.tasks.filter(function (task) { return task.id !== id; });
    });

    state.data = data;

    var hasPending = plan.fieldOverrides.length > 0 ||
      plan.pendingDeletes.length > 0 ||
      plan.conflicts.some(function (conflict) { return conflict.kind === 'soft'; });

    state.dirty = hasPending;
    state.publishPayload = null;
    state.draftInfo = hasPending ? {
      savedAt: new Date().toISOString(),
      stale: false
    } : null;

    if (hasPending) CS.saveDraftNow();
    else CS.clearDraft();

    return hasPending;
  };

  CS.conflictSummary = function (plan) {
    if (!plan || !plan.conflicts.length) return '';
    var lines = plan.conflicts.slice(0, 8).map(function (conflict) {
      var field = conflict.field ? '（' + (FIELD_LABELS[conflict.field] || conflict.field) + '）' : '';
      return '· ' + (conflict.name || conflict.id || '未知任务') + field + '：' + conflict.reason;
    });
    if (plan.conflicts.length > 8) {
      lines.push('· 还有 ' + (plan.conflicts.length - 8) + ' 条冲突未显示');
    }
    return lines.join('\n');
  };

  CS.getPublishBase = function () {
    var state = CS.state;
    if (state.base) return state.base;
    if (state.published && state.draftInfo && !state.draftInfo.stale) return state.published;
    if (state.published && !state.dirty) return state.published;
    return null;
  };

  /* 把线上 data.js 文本解析为原始项目对象。 */
  CS.parseDataText = function (text) {
    var raw = String(text || '');
    var marker = raw.indexOf('window.PROJECT_DATA');
    if (marker === -1) throw new Error('线上 data.js 缺少 window.PROJECT_DATA');
    var eq = raw.indexOf('=', marker);
    if (eq === -1) throw new Error('线上 data.js 格式错误');
    var jsonText = raw.slice(eq + 1).trim();
    if (jsonText.charAt(jsonText.length - 1) === ';') jsonText = jsonText.slice(0, -1);
    return JSON.parse(jsonText);
  };

  CS.b64ToUtf8 = function (b64) {
    var bin = atob(String(b64 || '').replace(/\s/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  };
})();