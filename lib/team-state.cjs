'use strict';

const crypto = require('node:crypto');
const { fields, array, text, identifier, digest, instant, integer, stringList } = require('./validation.cjs');
const { ROLE_IDS } = require('./team-router.cjs');

const ROLES = new Set(ROLE_IDS);
const PLAN_KEYS = new Set(['schema', 'teamId', 'now', 'deadlineAt', 'maxTurns', 'maxPeerHops', 'sourceBindings', 'acceptance', 'tasks']);
const SOURCE_KEYS = new Set(['id', 'sha256']);
const TASK_INPUT_KEYS = new Set(['id', 'ownerRoleId', 'objective', 'dependsOn']);
const STATE_KEYS = new Set(['schema', 'teamId', 'revision', 'createdAt', 'updatedAt', 'deadlineAt', 'maxTurns', 'maxPeerHops', 'turnsUsed', 'peerHopsUsed', 'spentDispatchIds', 'sourceBindings', 'acceptance', 'sourceFingerprint', 'criteriaFingerprint', 'planFingerprint', 'tasks', 'allCandidatesAccepted', 'runtimeAccepted', 'stateFingerprint']);
const TASK_STATE_KEYS = new Set(['id', 'ownerRoleId', 'objective', 'dependsOn', 'status', 'failures', 'dispatchId', 'resultHash', 'candidateSummary', 'peerFrom', 'escalatedTo', 'review']);
const REVIEW_KEYS = new Set(['reviewerCapability', 'evidencePath', 'evidenceSha256', 'coordinatorAttested', 'cryptographicallyAuthenticated', 'runtimeVerified']);
const ADVANCE_KEYS = new Set(['schema', 'state', 'expectedRevision', 'expectedStateFingerprint', 'now', 'action']);
const ACTION_KEYS = new Set(['type', 'taskId', 'fromTaskId', 'toTaskId', 'actorRoleId', 'dispatchId', 'resultHash', 'sourceFingerprint', 'criteriaFingerprint', 'summary', 'reason', 'reviewerCapability', 'reviewEvidence', 'coordinatorAttested']);
const EVIDENCE_KEYS = new Set(['path', 'sha256']);
const BINDING_KEYS = ['sourceFingerprint', 'criteriaFingerprint'];
const REVIEW_ACTION_KEYS = ['reviewerCapability', 'reviewEvidence', 'coordinatorAttested'];
const ACTION_FIELDS = {
  dispatch: ['type', 'taskId', 'actorRoleId', 'dispatchId', ...BINDING_KEYS],
  result: ['type', 'taskId', 'dispatchId', 'resultHash', 'summary', ...BINDING_KEYS],
  fail: ['type', 'taskId', 'dispatchId', 'reason'],
  'peer-hop': ['type', 'fromTaskId', 'toTaskId'],
  accept: ['type', 'taskId', ...BINDING_KEYS, ...REVIEW_ACTION_KEYS],
  reject: ['type', 'taskId', 'reason', ...BINDING_KEYS, ...REVIEW_ACTION_KEYS],
  reopen: ['type', 'taskId', 'reason', ...BINDING_KEYS, ...REVIEW_ACTION_KEYS],
  resume: ['type', 'taskId', 'reason', ...BINDING_KEYS, ...REVIEW_ACTION_KEYS],
};
const STATUSES = new Set(['pending', 'running', 'candidate', 'accepted-candidate', 'escalated']);
const MAX_DURATION_MS = 30 * 60 * 1000;

function fp(parts) {
  const canonical = parts.map(part => { const value = String(part); return `${Buffer.byteLength(value, 'utf8')}:${value}`; }).join('|');
  return crypto.createHash('sha256').update(canonical).digest('hex');
}
function sourceList(value) {
  const result = array(value, 'sourceBindings', 20, 1).map((entry, index) => {
    const source = fields(entry, `sourceBindings[${index}]`, SOURCE_KEYS);
    return { id: identifier(source.get('id'), `sourceBindings[${index}].id`), sha256: digest(source.get('sha256'), `sourceBindings[${index}].sha256`) };
  });
  if (new Set(result.map(item => item.id)).size !== result.length) throw new TypeError('sourceBindings: duplicate id');
  return result;
}
function validateDag(tasks) {
  const byId = new Map(tasks.map(task => [task.id, task]));
  for (const task of tasks) for (const dependency of task.dependsOn) {
    if (!byId.has(dependency)) throw new TypeError(`tasks.${task.id}: unknown dependency`);
    if (dependency === task.id) throw new TypeError(`tasks.${task.id}: self dependency`);
  }
  const visiting = new Set(), visited = new Set();
  function visit(id) {
    if (visiting.has(id)) throw new TypeError('tasks: dependency cycle');
    if (visited.has(id)) return;
    visiting.add(id); for (const dependency of byId.get(id).dependsOn) visit(dependency); visiting.delete(id); visited.add(id);
  }
  for (const task of tasks) visit(task.id);
}
function taskInputs(value) {
  const result = array(value, 'tasks', 12, 1).map((entry, index) => {
    const source = fields(entry, `tasks[${index}]`, TASK_INPUT_KEYS);
    const ownerRoleId = source.get('ownerRoleId');
    if (typeof ownerRoleId !== 'string' || !ROLES.has(ownerRoleId)) throw new TypeError(`tasks[${index}].ownerRoleId: unknown role`);
    return { id: identifier(source.get('id'), `tasks[${index}].id`), ownerRoleId, objective: text(source.get('objective'), `tasks[${index}].objective`, 500), dependsOn: stringList(source.get('dependsOn'), `tasks[${index}].dependsOn`, 11, 80, 0, true) };
  });
  if (new Set(result.map(task => task.id)).size !== result.length) throw new TypeError('tasks: duplicate id');
  validateDag(result); return result;
}
function sourceFingerprint(items) { return fp(items.flatMap(item => [item.id, item.sha256])); }
function criteriaFingerprint(items) { return fp(items); }
function planFingerprint(teamId, createdAt, deadlineAt, maxTurns, maxPeerHops, sourceFp, criteriaFp, tasks) { return fp([teamId, createdAt, deadlineAt, maxTurns, maxPeerHops, sourceFp, criteriaFp, ...tasks.flatMap(task => [task.id, task.ownerRoleId, task.objective, ...task.dependsOn])]); }
function reviewCopy(review) { return review ? { ...review } : null; }
function taskCopy(task) { return { ...task, dependsOn: task.dependsOn.slice(), review: reviewCopy(task.review) }; }
function coreState(state) { const { stateFingerprint, ...core } = state; return core; }
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}
function stateFingerprint(state) { return fp([canonical(coreState(state))]); }
function seal(state) {
  const core = coreState(state);
  const tasks = core.tasks.map(item => { const copy = taskCopy(item); copy.dependsOn = Object.freeze(copy.dependsOn); if (copy.review) Object.freeze(copy.review); return Object.freeze(copy); });
  return Object.freeze({ ...core, stateFingerprint: stateFingerprint(core), spentDispatchIds: Object.freeze(core.spentDispatchIds.slice()), sourceBindings: Object.freeze(core.sourceBindings.map(item => Object.freeze({ ...item }))), acceptance: Object.freeze(core.acceptance.slice()), tasks: Object.freeze(tasks) });
}

function planTeam(input) {
  const source = fields(input, 'input', PLAN_KEYS);
  if (source.get('schema') !== 'agent-workbench-plan-input-v1') throw new TypeError('input.schema: invalid');
  const teamId = identifier(source.get('teamId'), 'input.teamId'), now = instant(source.get('now'), 'input.now'), deadline = instant(source.get('deadlineAt'), 'input.deadlineAt');
  if (deadline.milliseconds <= now.milliseconds || deadline.milliseconds - now.milliseconds > MAX_DURATION_MS) throw new TypeError('input.deadlineAt: must be within 30 minutes');
  const maxTurns = integer(source.get('maxTurns'), 'input.maxTurns', 1, 24), maxPeerHops = integer(source.get('maxPeerHops'), 'input.maxPeerHops', 0, 12);
  const sources = sourceList(source.get('sourceBindings'));
  const acceptance = array(source.get('acceptance'), 'acceptance', 10, 1).map((item, index) => text(item, `acceptance[${index}]`, 500));
  const tasks = taskInputs(source.get('tasks'));
  if (maxTurns < tasks.length) throw new TypeError('input.maxTurns: below task count');
  const sourceFp = sourceFingerprint(sources), criteriaFp = criteriaFingerprint(acceptance);
  const state = { schema: 'agent-workbench-team-state-v2', teamId, revision: 0, createdAt: now.value, updatedAt: now.value, deadlineAt: deadline.value, maxTurns, maxPeerHops, turnsUsed: 0, peerHopsUsed: 0, spentDispatchIds: [], sourceBindings: sources, acceptance, sourceFingerprint: sourceFp, criteriaFingerprint: criteriaFp, planFingerprint: planFingerprint(teamId, now.value, deadline.value, maxTurns, maxPeerHops, sourceFp, criteriaFp, tasks), tasks: tasks.map(task => ({ ...task, status: 'pending', failures: 0, dispatchId: null, resultHash: null, candidateSummary: null, peerFrom: null, escalatedTo: null, review: null })), allCandidatesAccepted: false, runtimeAccepted: false };
  return seal(state);
}

function restoredState(value) {
  const source = fields(value, 'state', STATE_KEYS);
  if (source.get('schema') !== 'agent-workbench-team-state-v2') throw new TypeError('state.schema: v2 required; create a new plan for legacy snapshots');
  const teamId = identifier(source.get('teamId'), 'state.teamId'), revision = integer(source.get('revision'), 'state.revision', 0, 1000);
  const created = instant(source.get('createdAt'), 'state.createdAt'), deadline = instant(source.get('deadlineAt'), 'state.deadlineAt');
  const updated = instant(source.get('updatedAt'), 'state.updatedAt');
  if (updated.milliseconds < created.milliseconds || updated.milliseconds > deadline.milliseconds || (revision === 0 && updated.value !== created.value)) throw new TypeError('state time chronology invariant');
  if (deadline.milliseconds <= created.milliseconds || deadline.milliseconds - created.milliseconds > MAX_DURATION_MS) throw new TypeError('state deadline: invalid');
  const maxTurns = integer(source.get('maxTurns'), 'state.maxTurns', 1, 24), maxPeerHops = integer(source.get('maxPeerHops'), 'state.maxPeerHops', 0, 12);
  const turnsUsed = integer(source.get('turnsUsed'), 'state.turnsUsed', 0, maxTurns), peerHopsUsed = integer(source.get('peerHopsUsed'), 'state.peerHopsUsed', 0, maxPeerHops);
  const spentDispatchIds = stringList(source.get('spentDispatchIds'), 'state.spentDispatchIds', 24, 80, 0, true);
  if (turnsUsed !== spentDispatchIds.length + peerHopsUsed) throw new TypeError('state turn and dispatch accounting binding invariant');
  const sources = sourceList(source.get('sourceBindings'));
  const acceptance = array(source.get('acceptance'), 'state.acceptance', 10, 1).map((item, index) => text(item, `state.acceptance[${index}]`, 500));
  const sourceFp = digest(source.get('sourceFingerprint'), 'state.sourceFingerprint'), criteriaFp = digest(source.get('criteriaFingerprint'), 'state.criteriaFingerprint'), planFp = digest(source.get('planFingerprint'), 'state.planFingerprint');
  if (sourceFp !== sourceFingerprint(sources) || criteriaFp !== criteriaFingerprint(acceptance)) throw new TypeError('state binding fingerprint mismatch');
  const rawTasks = array(source.get('tasks'), 'state.tasks', 12, 1);
  const tasks = rawTasks.map((entry, index) => {
    const item = fields(entry, `state.tasks[${index}]`, TASK_STATE_KEYS);
    const ownerRoleId = item.get('ownerRoleId'); if (typeof ownerRoleId !== 'string' || !ROLES.has(ownerRoleId)) throw new TypeError(`state.tasks[${index}].ownerRoleId: unknown role`);
    const status = item.get('status'); if (!STATUSES.has(status)) throw new TypeError(`state.tasks[${index}].status: invalid`);
    const nullableId = (value, label) => value === null ? null : identifier(value, label);
    const nullableHash = (value, label) => value === null ? null : digest(value, label);
    const nullableText = (value, label) => value === null ? null : text(value, label, 1000);
    let review = null;
    if (item.get('review') !== null) {
      const r = fields(item.get('review'), `state.tasks[${index}].review`, REVIEW_KEYS);
      if (r.get('reviewerCapability') !== 'lead-reviewer' || r.get('coordinatorAttested') !== true || r.get('cryptographicallyAuthenticated') !== false || r.get('runtimeVerified') !== false) throw new TypeError('state review attestation: invalid');
      review = { reviewerCapability: 'lead-reviewer', evidencePath: text(r.get('evidencePath'), 'review.evidencePath', 240), evidenceSha256: digest(r.get('evidenceSha256'), 'review.evidenceSha256'), coordinatorAttested: true, cryptographicallyAuthenticated: false, runtimeVerified: false };
    }
    const task = { id: identifier(item.get('id'), `state.tasks[${index}].id`), ownerRoleId, objective: text(item.get('objective'), `state.tasks[${index}].objective`, 500), dependsOn: stringList(item.get('dependsOn'), `state.tasks[${index}].dependsOn`, 11, 80, 0, true), status, failures: integer(item.get('failures'), `state.tasks[${index}].failures`, 0, 24), dispatchId: nullableId(item.get('dispatchId'), 'dispatchId'), resultHash: nullableHash(item.get('resultHash'), 'resultHash'), candidateSummary: nullableText(item.get('candidateSummary'), 'candidateSummary'), peerFrom: nullableId(item.get('peerFrom'), 'peerFrom'), escalatedTo: nullableId(item.get('escalatedTo'), 'escalatedTo'), review };
    if ((status === 'running') !== (task.dispatchId !== null)) throw new TypeError('state task dispatch invariant');
    if (['candidate', 'accepted-candidate'].includes(status) !== (task.resultHash !== null)) throw new TypeError('state task result invariant');
    if ((status === 'accepted-candidate') !== (task.review !== null)) throw new TypeError('state task review invariant');
    if ((task.resultHash !== null) !== (task.candidateSummary !== null)) throw new TypeError('state task summary invariant');
    if (status === 'escalated' ? task.failures < 2 || task.escalatedTo !== 'lead-reviewer' : task.escalatedTo !== null) throw new TypeError('state escalation invariant');
    return task;
  });
  if (new Set(tasks.map(task => task.id)).size !== tasks.length) throw new TypeError('state.tasks: duplicate id'); validateDag(tasks);
  const minimumAttempts = tasks.reduce((total, task) => total + task.failures + (['running', 'candidate', 'accepted-candidate'].includes(task.status) ? 1 : 0), 0);
  if (maxTurns < tasks.length || minimumAttempts > spentDispatchIds.length) throw new TypeError('state turn and dispatch accounting binding invariant');
  if (tasks.filter(task => task.peerFrom !== null).length > peerHopsUsed) throw new TypeError('state peer hop accounting invariant');
  const byId = new Map(tasks.map(task => [task.id, task]));
  const activeIds = tasks.filter(task => task.dispatchId).map(task => task.dispatchId);
  if (new Set(activeIds).size !== activeIds.length) throw new TypeError('state duplicate active dispatch invariant');
  for (const task of tasks) {
    if (['running', 'candidate', 'accepted-candidate'].includes(task.status) && !task.dependsOn.every(id => byId.get(id).status === 'accepted-candidate')) throw new TypeError('state dependency acceptance invariant');
    if (task.peerFrom && (task.peerFrom === task.id || !byId.has(task.peerFrom) || !['candidate', 'accepted-candidate'].includes(byId.get(task.peerFrom).status))) throw new TypeError('state peer source invariant');
  }
  if (planFp !== planFingerprint(teamId, created.value, deadline.value, maxTurns, maxPeerHops, sourceFp, criteriaFp, tasks)) throw new TypeError('state plan fingerprint mismatch');
  for (const task of tasks) if (task.dispatchId && !spentDispatchIds.includes(task.dispatchId)) throw new TypeError('state spent dispatch invariant');
  const allCandidatesAccepted = tasks.every(task => task.status === 'accepted-candidate');
  if (source.get('allCandidatesAccepted') !== allCandidatesAccepted || source.get('runtimeAccepted') !== false) throw new TypeError('state acceptance invariant');
  const state = { schema: 'agent-workbench-team-state-v2', teamId, revision, createdAt: created.value, updatedAt: updated.value, deadlineAt: deadline.value, maxTurns, maxPeerHops, turnsUsed, peerHopsUsed, spentDispatchIds, sourceBindings: sources, acceptance, sourceFingerprint: sourceFp, criteriaFingerprint: criteriaFp, planFingerprint: planFp, tasks, allCandidatesAccepted, runtimeAccepted: false };
  const claimed = digest(source.get('stateFingerprint'), 'state.stateFingerprint');
  if (claimed !== stateFingerprint(state)) throw new TypeError('state fingerprint mismatch');
  return { ...state, stateFingerprint: claimed };
}

function advanceTeam(input) {
  const request = fields(input, 'input', ADVANCE_KEYS);
  if (request.get('schema') !== 'agent-workbench-advance-input-v1') throw new TypeError('input.schema: invalid');
  const state = restoredState(request.get('state'));
  if (integer(request.get('expectedRevision'), 'input.expectedRevision', 0, 1000) !== state.revision || digest(request.get('expectedStateFingerprint'), 'input.expectedStateFingerprint') !== state.stateFingerprint) throw new TypeError('stale state revision or fingerprint');
  const now = instant(request.get('now'), 'input.now'); if (now.milliseconds >= Date.parse(state.deadlineAt)) throw new TypeError('team deadline exceeded');
  if (now.milliseconds < Date.parse(state.updatedAt)) throw new TypeError('input.now: time cannot move before creation or backward');
  const rawAction = request.get('action');
  const header = fields(rawAction, 'input.action', ACTION_KEYS, new Set(['type']));
  const type = header.get('type'); if (typeof type !== 'string' || !Object.hasOwn(ACTION_FIELDS, type)) throw new TypeError('input.action.type: invalid');
  const requiredKeys = new Set(ACTION_FIELDS[type]), allowedKeys = new Set(requiredKeys);
  if (type === 'fail' || type === 'peer-hop') for (const key of BINDING_KEYS) allowedKeys.add(key);
  if (['accept', 'reject', 'reopen', 'resume'].includes(type)) allowedKeys.add('actorRoleId');
  const action = fields(rawAction, 'action', allowedKeys, requiredKeys);
  const tasks = state.tasks.map(taskCopy), byId = new Map(tasks.map(task => [task.id, task]));
  const taskId = action.has('taskId') ? identifier(action.get('taskId'), 'action.taskId') : null;
  const task = taskId ? byId.get(taskId) : null; if (taskId && !task) throw new TypeError('action.taskId: unknown task');
  let turnsUsed = state.turnsUsed, peerHopsUsed = state.peerHopsUsed, spent = state.spentDispatchIds.slice(), changed = true, delta;
  const sameBinding = () => {
    if (digest(action.get('sourceFingerprint'), 'action.sourceFingerprint') !== state.sourceFingerprint || digest(action.get('criteriaFingerprint'), 'action.criteriaFingerprint') !== state.criteriaFingerprint) throw new TypeError('action binding mismatch');
  };
  const optionalBinding = () => { if (action.has('sourceFingerprint') || action.has('criteriaFingerprint')) sameBinding(); };
  const reviewedDecision = () => {
    sameBinding();
    if (action.get('reviewerCapability') !== 'lead-reviewer' || action.get('coordinatorAttested') !== true) throw new TypeError('lead-reviewer coordinator attestation required');
    if (action.has('actorRoleId') && action.get('actorRoleId') !== 'lead-reviewer') throw new TypeError('independent lead-reviewer actor required; worker roles cannot review');
    const evidence = fields(action.get('reviewEvidence'), 'action.reviewEvidence', EVIDENCE_KEYS);
    return { reviewerCapability: 'lead-reviewer', evidencePath: text(evidence.get('path'), 'action.reviewEvidence.path', 240), evidenceSha256: digest(evidence.get('sha256'), 'action.reviewEvidence.sha256'), coordinatorAttested: true, cryptographicallyAuthenticated: false, runtimeVerified: false };
  };
  if (type === 'dispatch') {
    const dispatchId = identifier(action.get('dispatchId'), 'action.dispatchId'), actor = action.get('actorRoleId');
    if (typeof actor !== 'string' || actor !== task.ownerRoleId) throw new TypeError('action.actorRoleId: task owner required');
    sameBinding();
    if (task.status === 'running' && task.dispatchId === dispatchId) { changed = false; delta = { type: 'idempotent-dispatch', taskId, dispatchId }; }
    else {
      if (task.status !== 'pending') throw new TypeError('task is not dispatchable');
      if (spent.includes(dispatchId)) throw new TypeError('dispatchId already spent');
      if (!task.dependsOn.every(id => byId.get(id).status === 'accepted-candidate')) throw new TypeError('task dependencies are not ready');
      if (turnsUsed >= state.maxTurns) throw new TypeError('team turn budget exhausted');
      task.status = 'running'; task.dispatchId = dispatchId; task.escalatedTo = null; spent.push(dispatchId); turnsUsed += 1; delta = { type, taskId, dispatchId, status: 'running' };
    }
  } else if (type === 'result') {
    const dispatchId = identifier(action.get('dispatchId'), 'action.dispatchId'); if (task.status !== 'running' || task.dispatchId !== dispatchId) throw new TypeError('result dispatch binding mismatch'); sameBinding();
    task.status = 'candidate'; task.dispatchId = null; task.resultHash = digest(action.get('resultHash'), 'action.resultHash'); task.candidateSummary = text(action.get('summary'), 'action.summary', 1000); task.review = null; delta = { type, taskId, status: 'candidate', resultHash: task.resultHash };
  } else if (type === 'fail') {
    optionalBinding();
    const dispatchId = identifier(action.get('dispatchId'), 'action.dispatchId'); if (task.status !== 'running' || task.dispatchId !== dispatchId) throw new TypeError('failure dispatch binding mismatch');
    task.failures += 1; task.dispatchId = null; task.status = task.failures >= 2 ? 'escalated' : 'pending'; task.escalatedTo = task.failures >= 2 ? 'lead-reviewer' : null; delta = { type, taskId, status: task.status, reason: text(action.get('reason'), 'action.reason', 500), failures: task.failures };
  } else if (type === 'peer-hop') {
    optionalBinding();
    const fromId = identifier(action.get('fromTaskId'), 'action.fromTaskId'), toId = identifier(action.get('toTaskId'), 'action.toTaskId'); const from = byId.get(fromId), to = byId.get(toId);
    if (!from || !to || from.status !== 'candidate' || to.status !== 'pending' || to.peerFrom !== null) throw new TypeError('peer hop tasks are not eligible');
    if (peerHopsUsed >= state.maxPeerHops) throw new TypeError('peer hop budget exhausted'); if (turnsUsed >= state.maxTurns) throw new TypeError('team turn budget exhausted');
    to.peerFrom = fromId; peerHopsUsed += 1; turnsUsed += 1; delta = { type, fromTaskId: fromId, toTaskId: toId };
  } else if (type === 'accept') {
    if (task.status !== 'candidate') throw new TypeError('task has no reviewable candidate');
    task.review = reviewedDecision(); task.status = 'accepted-candidate';
    delta = { type, taskId, status: 'accepted-candidate', runtimeAccepted: false };
  } else {
    const review = reviewedDecision(), reason = text(action.get('reason'), 'action.reason', 500);
    if (type === 'resume' ? task.status !== 'escalated' : type === 'reject' ? task.status !== 'candidate' : !['candidate', 'accepted-candidate'].includes(task.status)) throw new TypeError('task is not eligible for ' + type);
    if (turnsUsed >= state.maxTurns) throw new TypeError('team turn budget exhausted; correction requires a new bounded plan');
    const affected = new Set([taskId]);
    // Peer-fed work is an evidence consumer too, even without a DAG dependency.
    let expanding = true;
    while (expanding) {
      expanding = false;
      for (const item of tasks) if (!affected.has(item.id) && (item.dependsOn.some(id => affected.has(id)) || affected.has(item.peerFrom))) { affected.add(item.id); expanding = true; }
    }
    const invalidated = tasks.filter(item => affected.has(item.id)).map(item => ({ taskId: item.id, previousStatus: item.status, resultHash: item.resultHash, dispatchId: item.dispatchId }));
    for (const item of tasks) if (affected.has(item.id)) {
      Object.assign(item, { status: 'pending', dispatchId: null, resultHash: null, candidateSummary: null, peerFrom: null, escalatedTo: null, review: null });
    }
    delta = { type, taskId, status: 'pending', reason, review, invalidated, runtimeAccepted: false };
  }
  if (!changed) return { schema: 'agent-workbench-team-delta-v1', changed: false, revision: state.revision, state: seal(state), delta };
  const next = { ...state, revision: state.revision + 1, updatedAt: now.value, turnsUsed, peerHopsUsed, spentDispatchIds: spent, tasks, allCandidatesAccepted: tasks.every(item => item.status === 'accepted-candidate'), runtimeAccepted: false };
  return { schema: 'agent-workbench-team-delta-v1', changed: true, revision: next.revision, state: seal(next), delta };
}

function validateTeam(state) { return seal(restoredState(state)); }

function replayTeam(input) {
  const request = fields(input, 'input', new Set(['schema', 'plan', 'events']));
  if (request.get('schema') !== 'agent-workbench-replay-input-v1') throw new TypeError('input.schema: invalid');
  let state = planTeam(request.get('plan'));
  const events = array(request.get('events'), 'input.events', 200);
  const eventKeys = new Set(['expectedRevision', 'expectedStateFingerprint', 'now', 'action']);
  const deltas = [];
  for (let index = 0; index < events.length; index += 1) {
    const event = fields(events[index], `input.events[${index}]`, eventKeys);
    const output = advanceTeam({ schema: 'agent-workbench-advance-input-v1', state, expectedRevision: event.get('expectedRevision'), expectedStateFingerprint: event.get('expectedStateFingerprint'), now: event.get('now'), action: event.get('action') });
    state = output.state; deltas.push(output.delta);
  }
  return { schema: 'agent-workbench-replay-result-v1', eventsApplied: events.length, state, deltas, runtimeAccepted: false };
}

module.exports = { planTeam, advanceTeam, validateTeam, replayTeam };
