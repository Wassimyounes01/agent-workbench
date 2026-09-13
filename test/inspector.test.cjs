'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { planTeam, advanceTeam } = require('../lib/team-state.cjs');
const { inspectTeam, buildTaskBrief } = require('../lib/team-inspector.cjs');

const sha = value => value.repeat(64);
const NOW = '2026-09-13T12:00:00.000Z';
const LATER = '2026-09-13T12:05:00.000Z';
const plan = () => planTeam({
  schema: 'agent-workbench-plan-input-v1', teamId: 'inspect-team', now: NOW, deadlineAt: '2026-09-13T12:25:00.000Z', maxTurns: 12, maxPeerHops: 2,
  sourceBindings: [{ id: 'contract', sha256: sha('a') }], acceptance: ['Bound evidence.'],
  tasks: [
    { id: 'root', ownerRoleId: 'workbench-research', objective: 'Collect source evidence.', dependsOn: [] },
    { id: 'critical', ownerRoleId: 'workbench-systems', objective: 'Implement critical path.', dependsOn: ['root'] },
    { id: 'short', ownerRoleId: 'workbench-design', objective: 'Implement independent branch.', dependsOn: ['root'] },
    { id: 'tail', ownerRoleId: 'workbench-critic', objective: 'Review critical work.', dependsOn: ['critical'] },
    { id: 'free', ownerRoleId: 'workbench-design', objective: 'Prepare independent evidence.', dependsOn: [] }
  ]
});
function action(state, action) {
  return advanceTeam({ schema: 'agent-workbench-advance-input-v1', state, expectedRevision: state.revision, expectedStateFingerprint: state.stateFingerprint, now: LATER, action }).state;
}
function bound(state, type, taskId, extra = {}) {
  return { type, taskId, sourceFingerprint: state.sourceFingerprint, criteriaFingerprint: state.criteriaFingerprint, ...extra };
}
function acceptedRoot() {
  let state = plan();
  state = action(state, bound(state, 'dispatch', 'root', { actorRoleId: 'workbench-research', dispatchId: 'root-dispatch' }));
  state = action(state, bound(state, 'result', 'root', { dispatchId: 'root-dispatch', resultHash: sha('b'), summary: 'Source evidence collected.' }));
  return action(state, bound(state, 'accept', 'root', { reviewerCapability: 'lead-reviewer', reviewEvidence: { path: 'evidence/root-review.json', sha256: sha('c') }, coordinatorAttested: true }));
}

test('schedules validated ready work by longest remaining critical path with stable order', () => {
  const state = acceptedRoot();
  const out = inspectTeam(state, { maxConcurrent: 1, now: LATER });
  assert.deepEqual(out.schedule.map(item => item.id), ['critical']);
  assert.equal(out.blocked.find(item => item.id === 'tail').reason, 'dependency-not-accepted:critical');
  assert.equal(out.blocked.find(item => item.id === 'short').reason, 'concurrency-capacity-exhausted');
  assert.equal(out.blocked.find(item => item.id === 'free').reason, 'concurrency-capacity-exhausted');
  assert.equal(out.remaining.turns, 11);
});

test('separates running, candidates, escalation, and expiry without dispatching', () => {
  let state = acceptedRoot();
  state = action(state, bound(state, 'dispatch', 'critical', { actorRoleId: 'workbench-systems', dispatchId: 'critical-dispatch' }));
  state = action(state, bound(state, 'result', 'critical', { dispatchId: 'critical-dispatch', resultHash: sha('d'), summary: 'Critical candidate.' }));
  state = action(state, bound(state, 'dispatch', 'short', { actorRoleId: 'workbench-design', dispatchId: 'short-dispatch' }));
  const out = inspectTeam(state, { maxConcurrent: 3, now: LATER });
  assert.deepEqual(out.candidates.map(item => item.id), ['critical']);
  assert.deepEqual(out.running.map(item => item.id), ['short']);
  assert.deepEqual(out.schedule.map(item => item.id), ['free']);
  const expired = inspectTeam(state, { maxConcurrent: 3, now: '2026-09-13T12:25:00.000Z' });
  assert.deepEqual(expired.schedule, []);
  assert.equal(expired.blocked.find(item => item.id === 'free').reason, 'deadline-exceeded');
});

test('reports second-failure escalation separately from pending blockers', () => {
  let state = plan();
  state = action(state, bound(state, 'dispatch', 'root', { actorRoleId: 'workbench-research', dispatchId: 'root-first' }));
  state = action(state, { type: 'fail', taskId: 'root', dispatchId: 'root-first', reason: 'first bounded failure' });
  state = action(state, bound(state, 'dispatch', 'root', { actorRoleId: 'workbench-research', dispatchId: 'root-second' }));
  state = action(state, { type: 'fail', taskId: 'root', dispatchId: 'root-second', reason: 'second bounded failure' });
  const out = inspectTeam(state, { now: LATER });
  assert.deepEqual(out.escalated, [{ id: 'root', ownerRoleId: 'workbench-research', failures: 2, escalatedTo: 'lead-reviewer' }]);
  assert.equal(out.blocked.find(item => item.id === 'critical').reason, 'dependency-not-accepted:root');
});

test('retains bounded peer evidence without treating it as an unrelated task', () => {
  let state = plan();
  state = action(state, bound(state, 'dispatch', 'root', { actorRoleId: 'workbench-research', dispatchId: 'root-dispatch' }));
  state = action(state, bound(state, 'result', 'root', { dispatchId: 'root-dispatch', resultHash: sha('b'), summary: 'Peer source candidate.' }));
  state = action(state, { type: 'peer-hop', fromTaskId: 'root', toTaskId: 'free' });
  const inspection = inspectTeam(state, { now: LATER });
  assert.deepEqual(inspection.schedule.map(item => item.id), ['free']);
  const brief = buildTaskBrief(state, 'free');
  assert.equal(brief.ok, true);
  assert.deepEqual(brief.dependencies, []);
  assert.deepEqual(brief.peerEvidence, {
    id: 'root', ownerRoleId: 'workbench-research', objective: 'Collect source evidence.', status: 'candidate', resultHash: sha('b'), candidateSummary: 'Peer source candidate.', review: null
  });
});

test('caps ready scheduling by dispatch turns even when peer hops leave free capacity', () => {
  const names = ['root', 'peer-one', 'peer-two', 'free-one', 'free-two'];
  let state = planTeam({ schema: 'agent-workbench-plan-input-v1', teamId: 'turn-budget', now: NOW, deadlineAt: '2026-09-13T12:25:00.000Z', maxTurns: 5, maxPeerHops: 2, sourceBindings: [{ id: 'contract', sha256: sha('a') }], acceptance: ['Bound scheduling.'], tasks: names.map((id, index) => ({ id, ownerRoleId: index ? 'workbench-design' : 'workbench-research', objective: `Task ${id}.`, dependsOn: [] })) });
  state = action(state, bound(state, 'dispatch', 'root', { actorRoleId: 'workbench-research', dispatchId: 'root-dispatch' }));
  state = action(state, bound(state, 'result', 'root', { dispatchId: 'root-dispatch', resultHash: sha('b'), summary: 'Peer source.' }));
  state = action(state, { type: 'peer-hop', fromTaskId: 'root', toTaskId: 'peer-one' });
  state = action(state, { type: 'peer-hop', fromTaskId: 'root', toTaskId: 'peer-two' });
  const out = inspectTeam(state, { maxConcurrent: 4, now: LATER });
  assert.equal(out.remaining.turns, 2);
  assert.equal(out.freeCapacity, 4);
  assert.deepEqual(out.schedule.map(item => item.id), ['peer-one', 'peer-two']);
  assert.deepEqual(out.blocked.map(item => [item.id, item.reason]), [['free-one', 'turn-budget-exhausted'], ['free-two', 'turn-budget-exhausted']]);
});

test('restores cloned state and rejects tampering, malformed options, and stale now', () => {
  const state = acceptedRoot();
  assert.deepEqual(inspectTeam(state), inspectTeam(JSON.parse(JSON.stringify(state))));
  const changed = structuredClone(state); changed.sourceBindings[0].sha256 = sha('f');
  assert.throws(() => inspectTeam(changed), /fingerprint|binding/);
  assert.throws(() => inspectTeam(state, { maxConcurrent: 0 }), /maxConcurrent/);
  assert.throws(() => inspectTeam(state, { maxConcurrent: 5 }), /maxConcurrent/);
  assert.throws(() => inspectTeam(state, { extra: true }), /unsupported/);
  assert.throws(() => inspectTeam(state, new Proxy({}, {})), /proxy/);
  assert.throws(() => inspectTeam(state, { now: '2026-09-13T11:59:59.999Z' }), /precedes/);
  assert.throws(() => inspectTeam(state, { now: '2026-09-13 12:05:00Z' }), /canonical/);
});

test('builds an evidence-bound direct-dependency brief with deterministic UTF-8 accounting', () => {
  const state = acceptedRoot();
  const brief = buildTaskBrief(state, 'critical', { maxBytes: 8192 });
  assert.equal(brief.ok, true);
  assert.equal(brief.task.objective, 'Implement critical path.');
  assert.equal(brief.updatedAt, LATER);
  assert.equal(brief.deadlineAt, '2026-09-13T12:25:00.000Z');
  assert.deepEqual(brief.remaining, { turns: 11, peerHops: 2 });
  assert.deepEqual(brief.dependencies.map(item => item.id), ['root']);
  assert.equal(brief.dependencies[0].review.evidencePath, 'evidence/root-review.json');
  assert.equal(Object.hasOwn(brief, 'tasks'), false);
  const { bytes, ...usable } = brief;
  assert.equal(bytes, Buffer.byteLength(JSON.stringify(usable), 'utf8'));
  assert.deepEqual(brief, buildTaskBrief(JSON.parse(JSON.stringify(state)), 'critical', { maxBytes: 8192 }));
});

test('briefs block unmet dependencies and refuse oversize evidence rather than truncating', () => {
  let state = acceptedRoot();
  state = action(state, bound(state, 'dispatch', 'critical', { actorRoleId: 'workbench-systems', dispatchId: 'critical-dispatch' }));
  state = action(state, bound(state, 'result', 'critical', { dispatchId: 'critical-dispatch', resultHash: sha('d'), summary: 'Critical candidate.' }));
  assert.deepEqual(buildTaskBrief(state, 'tail'), { ok: false, status: 'dependencies-unaccepted', taskId: 'tail', blockedDependencies: [{ id: 'critical', status: 'candidate' }] });
  const oversized = buildTaskBrief(state, 'critical', { maxBytes: 256 });
  assert.equal(oversized.ok, false); assert.equal(oversized.status, 'brief-too-large'); assert.ok(oversized.requiredBytes > oversized.maxBytes);
  assert.throws(() => buildTaskBrief(state, 'missing'), /unknown/);
  assert.throws(() => buildTaskBrief(state, 'critical', { maxBytes: 255 }), /maxBytes/);
  assert.throws(() => buildTaskBrief(state, 'critical', { maxBytes: '8192' }), /maxBytes/);
});
