'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { planTeam, advanceTeam } = require('../lib/index.cjs');
const sha = value => value.repeat(64);
const plan = (extra = {}) => ({ schema: 'agent-workbench-plan-input-v1', teamId: 'team-1', now: '2026-09-13T12:00:00.000Z', deadlineAt: '2026-09-13T12:25:00.000Z', maxTurns: 8, maxPeerHops: 2, sourceBindings: [{ id: 'contract', sha256: sha('a') }], acceptance: ['Evidence is bound.'], tasks: [{ id: 'first', ownerRoleId: 'workbench-research', objective: 'Collect evidence.', dependsOn: [] }, { id: 'second', ownerRoleId: 'workbench-critic', objective: 'Challenge it.', dependsOn: ['first'] }], ...extra });
function act(state, action, overrides = {}) { return advanceTeam({ schema: 'agent-workbench-advance-input-v1', state, expectedRevision: state.revision, expectedStateFingerprint: state.stateFingerprint, now: '2026-09-13T12:05:00.000Z', action, ...overrides }); }
function binding(state, type, taskId, extra = {}) { return { type, taskId, sourceFingerprint: state.sourceFingerprint, criteriaFingerprint: state.criteriaFingerprint, ...extra }; }
function dispatch(state, taskId = 'first', dispatchId = 'dispatch-1', actorRoleId = 'workbench-research') { return act(state, binding(state, 'dispatch', taskId, { actorRoleId, dispatchId })).state; }

test('plan is deeply frozen and binds sources, criteria, and DAG', () => {
  const state = planTeam(plan()); assert.equal(Object.isFrozen(state), true); assert.equal(Object.isFrozen(state.tasks), true); assert.equal(Object.isFrozen(state.tasks[1].dependsOn), true); assert.match(state.planFingerprint, /^[a-f0-9]{64}$/); assert.equal(state.runtimeAccepted, false);
});
test('cycle, unknown dependency, and unknown owner are rejected', () => {
  assert.throws(() => planTeam(plan({ tasks: [{ id: 'a', ownerRoleId: 'workbench-research', objective: 'A', dependsOn: ['b'] }, { id: 'b', ownerRoleId: 'workbench-critic', objective: 'B', dependsOn: ['a'] }] })), /cycle/);
  assert.throws(() => planTeam(plan({ tasks: [{ id: 'a', ownerRoleId: 'workbench-research', objective: 'A', dependsOn: ['missing'] }] })), /unknown dependency/);
  assert.throws(() => planTeam(plan({ tasks: [{ id: 'a', ownerRoleId: 'unknown', objective: 'A', dependsOn: [] }] })), /unknown role/);
});
test('dispatch requires the owner and ready dependencies', () => {
  const state = planTeam(plan()); assert.throws(() => dispatch(state, 'second', 'dispatch-2', 'workbench-critic'), /dependencies/); assert.throws(() => dispatch(state, 'first', 'dispatch-1', 'workbench-critic'), /owner/);
});
test('same running dispatch is idempotent without spending a turn', () => {
  const running = dispatch(planTeam(plan())); const out = act(running, binding(running, 'dispatch', 'first', { actorRoleId: 'workbench-research', dispatchId: 'dispatch-1' })); assert.equal(out.changed, false); assert.equal(out.state.turnsUsed, 1); assert.equal(out.revision, 1);
  assert.throws(() => act(running, binding(running, 'dispatch', 'first', { actorRoleId: 'workbench-research', dispatchId: 'dispatch-1', sourceFingerprint: sha('f') })), /binding mismatch/);
});
test('failed dispatch IDs remain spent and reject reuse', () => {
  let state = dispatch(planTeam(plan())); state = act(state, { type: 'fail', taskId: 'first', dispatchId: 'dispatch-1', reason: 'bounded failure' }).state; assert.equal(state.spentDispatchIds.includes('dispatch-1'), true); assert.throws(() => dispatch(state), /already spent/);
});
test('late results from a failed attempt cannot attach to a retry', () => {
  let state = dispatch(planTeam(plan())); state = act(state, { type: 'fail', taskId: 'first', dispatchId: 'dispatch-1', reason: 'failed' }).state; state = dispatch(state, 'first', 'dispatch-2'); assert.throws(() => act(state, binding(state, 'result', 'first', { dispatchId: 'dispatch-1', resultHash: sha('b'), summary: 'late' })), /dispatch binding/);
});
test('two failures escalate to lead reviewer', () => {
  let state = dispatch(planTeam(plan())); state = act(state, { type: 'fail', taskId: 'first', dispatchId: 'dispatch-1', reason: 'one' }).state; state = dispatch(state, 'first', 'dispatch-2'); state = act(state, { type: 'fail', taskId: 'first', dispatchId: 'dispatch-2', reason: 'two' }).state; assert.equal(state.tasks[0].status, 'escalated'); assert.equal(state.tasks[0].escalatedTo, 'lead-reviewer');
  assert.throws(() => dispatch(state, 'first', 'dispatch-3'), /not dispatchable/);
});
test('result and acceptance require immutable binding fingerprints', () => {
  const state = dispatch(planTeam(plan())); assert.throws(() => act(state, binding(state, 'result', 'first', { dispatchId: 'dispatch-1', resultHash: sha('b'), summary: 'candidate', sourceFingerprint: sha('f') })), /binding mismatch/);
});
test('acceptance retains reviewer evidence and never grants runtime acceptance', () => {
  let state = dispatch(planTeam(plan())); state = act(state, binding(state, 'result', 'first', { dispatchId: 'dispatch-1', resultHash: sha('b'), summary: 'candidate' })).state;
  state = act(state, binding(state, 'accept', 'first', { reviewerCapability: 'lead-reviewer', reviewEvidence: { path: 'evidence/review.json', sha256: sha('c') }, coordinatorAttested: true })).state;
  assert.equal(state.tasks[0].review.coordinatorAttested, true); assert.equal(state.tasks[0].review.cryptographicallyAuthenticated, false); assert.equal(state.tasks[0].review.runtimeVerified, false); assert.equal(Object.isFrozen(state.tasks[0].review), true); assert.equal(state.runtimeAccepted, false);
});
test('a plain reviewer string or missing evidence cannot accept', () => {
  let state = dispatch(planTeam(plan())); state = act(state, binding(state, 'result', 'first', { dispatchId: 'dispatch-1', resultHash: sha('b'), summary: 'candidate' })).state;
  assert.throws(() => act(state, binding(state, 'accept', 'first', { reviewerCapability: 'reviewer', reviewEvidence: { path: 'x', sha256: sha('c') }, coordinatorAttested: true })), /attestation/);
});
test('stale revision, stale fingerprint, and expired deadline reject', () => {
  const state = planTeam(plan()); const action = binding(state, 'dispatch', 'first', { actorRoleId: 'workbench-research', dispatchId: 'dispatch-1' });
  assert.throws(() => act(state, action, { expectedRevision: 1 }), /stale/); assert.throws(() => act(state, action, { expectedStateFingerprint: sha('f') }), /stale/); assert.throws(() => act(state, action, { now: '2026-09-13T12:25:00.001Z' }), /deadline/);
});
test('tampering with source, criteria, plan, or state fingerprints rejects restored state', () => {
  const state = JSON.parse(JSON.stringify(planTeam(plan())));
  for (const change of [copy => { copy.sourceBindings[0].sha256 = sha('b'); }, copy => { copy.acceptance[0] = 'Changed.'; }, copy => { copy.tasks[0].objective = 'Changed.'; }, copy => { copy.turnsUsed = 1; }]) {
    const copy = structuredClone(state); change(copy); assert.throws(() => act(copy, { type: 'fail', taskId: 'first', dispatchId: 'x', reason: 'x' }), /fingerprint|binding/);
  }
});
test('peer hops are bounded and consume the shared turn budget', () => {
  let state = dispatch(planTeam(plan())); state = act(state, binding(state, 'result', 'first', { dispatchId: 'dispatch-1', resultHash: sha('b'), summary: 'candidate' })).state;
  state = act(state, { type: 'peer-hop', fromTaskId: 'first', toTaskId: 'second' }).state; assert.equal(state.peerHopsUsed, 1); assert.equal(state.turnsUsed, 2); assert.throws(() => act(state, { type: 'peer-hop', fromTaskId: 'first', toTaskId: 'second' }), /eligible/);
});
test('non-string restored owner is rejected without coercion', () => {
  const state = JSON.parse(JSON.stringify(planTeam(plan()))); let calls = 0; state.tasks[0].ownerRoleId = { toString() { calls += 1; return 'workbench-research'; } }; assert.throws(() => act(state, { type: 'fail', taskId: 'first', dispatchId: 'x', reason: 'x' }), /unknown role/); assert.equal(calls, 0);
});
test('accessor and proxy state inputs fail before reads', () => {
  const state = planTeam(plan()); let calls = 0; const input = { schema: 'agent-workbench-advance-input-v1', state, expectedRevision: 0, expectedStateFingerprint: state.stateFingerprint, now: '2026-09-13T12:05:00.000Z', action: {} }; Object.defineProperty(input, 'state', { get() { calls += 1; return state; } }); assert.throws(() => advanceTeam(input), /accessor/); assert.equal(calls, 0); assert.throws(() => advanceTeam(new Proxy({}, {})), /proxy/);
});
