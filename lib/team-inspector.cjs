'use strict';

const { types } = require('node:util');
const { validateTeam } = require('./team-state.cjs');

const INSPECTION_SCHEMA = 'agent-workbench-team-inspection-v1';
const BRIEF_SCHEMA = 'agent-workbench-task-brief-v1';
const OPTION_KEYS = new Set(['maxConcurrent', 'now']);
const BRIEF_OPTION_KEYS = new Set(['maxBytes']);

function plainOptions(value, label, allowed) {
  if (types.isProxy(value)) throw new TypeError(`${label}: proxy rejected`);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`${label}: plain object required`);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new TypeError(`${label}: prototype rejected`);
  const result = new Map();
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !allowed.has(key)) throw new TypeError(`${label}: unsupported field`);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new TypeError(`${label}.${key}: accessor rejected`);
    result.set(key, descriptor.value);
  }
  return result;
}

function canonicalInstant(value, label) {
  if (typeof value !== 'string') throw new TypeError(`${label}: canonical timestamp required`);
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds) || new Date(milliseconds).toISOString() !== value) throw new TypeError(`${label}: canonical timestamp required`);
  return { value, milliseconds };
}

function taskId(value, label) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(value)) throw new TypeError(`${label}: invalid identifier`);
  return value;
}

function restored(state) {
  return validateTeam(state);
}

function inspectedOptions(state, value) {
  const source = plainOptions(value, 'options', OPTION_KEYS);
  const maxConcurrent = source.has('maxConcurrent') ? source.get('maxConcurrent') : 1;
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 4) throw new TypeError('options.maxConcurrent: invalid integer');
  const baseline = canonicalInstant(state.updatedAt, 'state.updatedAt');
  const now = source.has('now') ? canonicalInstant(source.get('now'), 'options.now') : baseline;
  if (now.milliseconds < baseline.milliseconds) throw new TypeError('options.now: precedes state.updatedAt');
  return { maxConcurrent, now };
}

function briefOptions(value) {
  const source = plainOptions(value, 'options', BRIEF_OPTION_KEYS);
  const maxBytes = source.has('maxBytes') ? source.get('maxBytes') : 8192;
  if (!Number.isInteger(maxBytes) || maxBytes < 256 || maxBytes > 131072) throw new TypeError('options.maxBytes: invalid integer');
  return { maxBytes };
}

function criticalPathLengths(tasks) {
  const children = new Map(tasks.map(task => [task.id, []]));
  for (const task of tasks) for (const dependency of task.dependsOn) children.get(dependency).push(task.id);
  const memo = new Map();
  function length(id) {
    if (memo.has(id)) return memo.get(id);
    const value = children.get(id).reduce((maximum, child) => Math.max(maximum, 1 + length(child)), 0);
    memo.set(id, value);
    return value;
  }
  for (const task of tasks) length(task.id);
  return memo;
}

function taskView(task, extra = {}) {
  return { id: task.id, ownerRoleId: task.ownerRoleId, ...extra };
}

function peerEvidence(task, byId) {
  if (task.peerFrom === null) return { valid: true, value: null };
  const source = byId.get(task.peerFrom);
  if (!source || !['candidate', 'accepted-candidate'].includes(source.status) || source.resultHash === null || source.candidateSummary === null) return { valid: false, reason: `peer-evidence-invalid:${task.peerFrom}` };
  return {
    valid: true,
    value: {
      id: source.id,
      ownerRoleId: source.ownerRoleId,
      objective: source.objective,
      status: source.status,
      resultHash: source.resultHash,
      candidateSummary: source.candidateSummary,
      review: source.review === null ? null : reviewReference(source.review)
    }
  };
}

function dependencyBlock(task, byId) {
  const unmet = task.dependsOn.filter(id => byId.get(id).status !== 'accepted-candidate');
  if (unmet.length) return `dependency-not-accepted:${unmet.join(',')}`;
  const peer = peerEvidence(task, byId);
  return peer.valid ? null : peer.reason;
}

function inspectTeam(state, options = {}) {
  const team = restored(state);
  const { maxConcurrent, now } = inspectedOptions(team, options);
  const deadline = canonicalInstant(team.deadlineAt, 'state.deadlineAt');
  const expired = now.milliseconds >= deadline.milliseconds;
  const byId = new Map(team.tasks.map(task => [task.id, task]));
  const order = new Map(team.tasks.map((task, index) => [task.id, index]));
  const paths = criticalPathLengths(team.tasks);
  const running = team.tasks.filter(task => task.status === 'running').map(task => taskView(task, { dispatchId: task.dispatchId }));
  const candidates = team.tasks.filter(task => task.status === 'candidate').map(task => taskView(task, { resultHash: task.resultHash, summary: task.candidateSummary }));
  const escalated = team.tasks.filter(task => task.status === 'escalated').map(task => taskView(task, { failures: task.failures, escalatedTo: task.escalatedTo }));
  const freeCapacity = Math.max(0, maxConcurrent - running.length);
  const remaining = { turns: team.maxTurns - team.turnsUsed, peerHops: team.maxPeerHops - team.peerHopsUsed };
  const blocked = [];
  const ready = [];
  for (const task of team.tasks) {
    if (task.status !== 'pending') continue;
    const dependencyReason = dependencyBlock(task, byId);
    if (expired) blocked.push(taskView(task, { reason: 'deadline-exceeded' }));
    else if (remaining.turns === 0) blocked.push(taskView(task, { reason: 'turn-budget-exhausted' }));
    else if (dependencyReason) blocked.push(taskView(task, { reason: dependencyReason }));
    else ready.push(task);
  }
  ready.sort((left, right) => paths.get(right.id) - paths.get(left.id) || order.get(left.id) - order.get(right.id) || left.id.localeCompare(right.id));
  const scheduleLimit = Math.min(freeCapacity, remaining.turns);
  const schedule = ready.slice(0, scheduleLimit).map(task => taskView(task, { objective: task.objective, dependsOn: task.dependsOn.slice(), criticalPathLength: paths.get(task.id) }));
  const overflowReason = remaining.turns < freeCapacity ? 'turn-budget-exhausted' : 'concurrency-capacity-exhausted';
  for (const task of ready.slice(scheduleLimit)) blocked.push(taskView(task, { reason: overflowReason }));
  return {
    schema: INSPECTION_SCHEMA,
    teamId: team.teamId,
    revision: team.revision,
    stateFingerprint: team.stateFingerprint,
    now: now.value,
    maxConcurrent,
    activeCount: running.length,
    freeCapacity,
    remaining,
    schedule,
    running,
    candidates,
    escalated,
    blocked
  };
}

function reviewReference(review) {
  return {
    reviewerCapability: review.reviewerCapability,
    evidencePath: review.evidencePath,
    evidenceSha256: review.evidenceSha256,
    coordinatorAttested: review.coordinatorAttested,
    runtimeVerified: review.runtimeVerified
  };
}

function buildTaskBrief(state, requestedTaskId, options = {}) {
  const team = restored(state);
  const id = taskId(requestedTaskId, 'taskId');
  const { maxBytes } = briefOptions(options);
  const task = team.tasks.find(item => item.id === id);
  if (!task) throw new TypeError('taskId: unknown task');
  const byId = new Map(team.tasks.map(item => [item.id, item]));
  const unmet = task.dependsOn.filter(dependency => byId.get(dependency).status !== 'accepted-candidate');
  if (unmet.length) return { ok: false, status: 'dependencies-unaccepted', taskId: id, blockedDependencies: unmet.map(dependency => ({ id: dependency, status: byId.get(dependency).status })) };
  const peer = peerEvidence(task, byId);
  if (!peer.valid) return { ok: false, status: 'peer-evidence-invalid', taskId: id, peerFrom: task.peerFrom };
  const dependencies = task.dependsOn.map(dependency => {
    const item = byId.get(dependency);
    return {
      id: item.id,
      ownerRoleId: item.ownerRoleId,
      objective: item.objective,
      resultHash: item.resultHash,
      candidateSummary: item.candidateSummary,
      review: reviewReference(item.review)
    };
  });
  const payload = {
    ok: true,
    schema: BRIEF_SCHEMA,
    teamId: team.teamId,
    revision: team.revision,
    stateFingerprint: team.stateFingerprint,
    updatedAt: team.updatedAt,
    deadlineAt: team.deadlineAt,
    remaining: { turns: team.maxTurns - team.turnsUsed, peerHops: team.maxPeerHops - team.peerHopsUsed },
    task: { id: task.id, ownerRoleId: task.ownerRoleId, objective: task.objective },
    sourceBindings: team.sourceBindings.map(binding => ({ id: binding.id, sha256: binding.sha256 })),
    sourceFingerprint: team.sourceFingerprint,
    criteriaFingerprint: team.criteriaFingerprint,
    acceptance: team.acceptance.slice(),
    dependencies,
    peerEvidence: peer.value
  };
  const requiredBytes = Buffer.byteLength(JSON.stringify(payload), 'utf8');
  if (requiredBytes > maxBytes) return { ok: false, status: 'brief-too-large', taskId: id, requiredBytes, maxBytes };
  return { ...payload, bytes: requiredBytes };
}

module.exports = { inspectTeam, buildTaskBrief };
