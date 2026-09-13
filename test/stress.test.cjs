'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { planTeam, advanceTeam, validateTeam, replayTeam } = require('../lib/index.cjs');
const { runReleaseLab } = require('../examples/release-lab.cjs');

const START_MS = Date.parse('2026-09-13T12:00:00.000Z');
const packageRoot = path.resolve(__dirname, '..'), cli = path.join(packageRoot, 'bin/workbench.cjs');
const at = seconds => new Date(START_MS + seconds * 1000).toISOString();
const hash = value => crypto.createHash('sha256').update(String(value)).digest('hex');
const objectHash = value => crypto.createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const roles = ['workbench-research', 'workbench-systems', 'workbench-design', 'workbench-critic'];
const simpleTasks = () => [
  { id: 'first', ownerRoleId: roles[0], objective: 'Collect evidence.', dependsOn: [] },
  { id: 'second', ownerRoleId: roles[3], objective: 'Challenge it.', dependsOn: ['first'] }
];
const makePlan = (tasks = simpleTasks(), extra = {}) => ({
  schema: 'agent-workbench-plan-input-v1',
  teamId: 'stress-team',
  now: at(0),
  deadlineAt: at(25 * 60),
  maxTurns: 24,
  maxPeerHops: 4,
  sourceBindings: [{ id: 'contract', sha256: hash('contract-v1') }],
  acceptance: ['Every result retains its current evidence bindings.'],
  tasks,
  ...extra
});
const binding = state => ({ sourceFingerprint: state.sourceFingerprint, criteriaFingerprint: state.criteriaFingerprint });
function request(state, now, action, overrides = {}) {
  return {
    schema: 'agent-workbench-advance-input-v1', state,
    expectedRevision: state.revision, expectedStateFingerprint: state.stateFingerprint,
    now, action, ...overrides
  };
}
function apply(state, now, action, overrides) { return advanceTeam(request(state, now, action, overrides)); }
function dispatchAction(state, taskId, dispatchId, actorRoleId, extra = {}) {
  return { type: 'dispatch', taskId, actorRoleId, dispatchId, ...binding(state), ...extra };
}
function resultAction(state, taskId, dispatchId, label) {
  return { type: 'result', taskId, dispatchId, resultHash: hash(label), summary: `Candidate ${label}.`, ...binding(state) };
}
function reviewAction(state, type, taskId, label, extra = {}) {
  return {
    type, taskId, sourceFingerprint: state.sourceFingerprint, criteriaFingerprint: state.criteriaFingerprint,
    reviewerCapability: 'lead-reviewer', actorRoleId: 'lead-reviewer', coordinatorAttested: true,
    reviewEvidence: { path: `evidence/${label}.json`, sha256: hash(`review-${label}`) }, ...extra
  };
}
function dispatch(state, now, taskId, dispatchId, actorRoleId, extra) { return apply(state, now, dispatchAction(state, taskId, dispatchId, actorRoleId, extra)).state; }
function result(state, now, taskId, dispatchId, label) { return apply(state, now, resultAction(state, taskId, dispatchId, label)).state; }
function accept(state, now, taskId, label) { return apply(state, now, reviewAction(state, 'accept', taskId, label)).state; }
function reseal(state) {
  const copy = structuredClone(state);
  delete copy.stateFingerprint;
  function canonical(value) {
    if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
    if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
    return JSON.stringify(value);
  }
  const value = canonical(copy), framed = `${Buffer.byteLength(value, 'utf8')}:${value}`;
  copy.stateFingerprint = crypto.createHash('sha256').update(framed).digest('hex');
  return copy;
}

test('chronology rejects actions before creation and backward after a transition', () => {
  let state = planTeam(makePlan());
  assert.throws(() => dispatch(state, at(-1), 'first', 'dispatch-early', roles[0]), /time|creation|backward/i);
  state = dispatch(state, at(10), 'first', 'dispatch-1', roles[0]);
  assert.throws(() => result(state, at(9), 'first', 'dispatch-1', 'late-clock'), /time|backward/i);
  assert.equal(state.updatedAt, at(10));
});

test('action schemas reject irrelevant fields, omitted task IDs, and stale optional bindings', () => {
  let state = planTeam(makePlan());
  assert.throws(() => dispatch(state, at(1), 'first', 'dispatch-extra', roles[0], { reason: 'wrong action field' }), /unsupported field|field count exceeds bound/);
  assert.throws(() => apply(state, at(1), { type: 'dispatch', actorRoleId: roles[0], dispatchId: 'dispatch-missing', ...binding(state) }), /action\.taskId: required/);
  state = dispatch(state, at(2), 'first', 'dispatch-1', roles[0]);
  assert.throws(() => apply(state, at(3), { type: 'fail', taskId: 'first', dispatchId: 'dispatch-1', reason: 'failed', sourceFingerprint: hash('stale'), criteriaFingerprint: state.criteriaFingerprint }), /binding mismatch/);
  state = result(state, at(3), 'first', 'dispatch-1', 'first');
  assert.throws(() => apply(state, at(4), { type: 'peer-hop', fromTaskId: 'first', toTaskId: 'second', sourceFingerprint: hash('stale'), criteriaFingerprint: state.criteriaFingerprint }), /binding mismatch/);
});

test('an explicitly identified worker cannot review its own candidate', () => {
  let state = planTeam(makePlan());
  state = result(dispatch(state, at(1), 'first', 'dispatch-1', roles[0]), at(2), 'first', 'dispatch-1', 'first');
  const selfReview = reviewAction(state, 'accept', 'first', 'self', { actorRoleId: roles[0] });
  assert.throws(() => apply(state, at(3), selfReview), /independent lead-reviewer|worker roles cannot review/i);
  state = accept(state, at(3), 'first', 'independent');
  assert.equal(state.tasks[0].status, 'accepted-candidate');
  assert.equal(state.runtimeAccepted, false);
});

test('candidate rejection clears stale output and supports a fresh reviewed correction', () => {
  let state = planTeam(makePlan());
  state = result(dispatch(state, at(1), 'first', 'dispatch-1', roles[0]), at(2), 'first', 'dispatch-1', 'old');
  const rejected = apply(state, at(3), reviewAction(state, 'reject', 'first', 'reject-old', { reason: 'Required evidence is missing.' }));
  state = rejected.state;
  assert.equal(rejected.delta.invalidated[0].resultHash, hash('old'));
  assert.deepEqual([state.tasks[0].status, state.tasks[0].resultHash, state.tasks[0].candidateSummary, state.tasks[0].review], ['pending', null, null, null]);
  assert.throws(() => apply(state, at(4), resultAction(state, 'first', 'dispatch-1', 'replayed-old')), /dispatch binding/);
  assert.throws(() => dispatch(state, at(4), 'first', 'dispatch-1', roles[0]), /already spent/);
  state = result(dispatch(state, at(4), 'first', 'dispatch-2', roles[0]), at(5), 'first', 'dispatch-2', 'corrected');
  state = accept(state, at(6), 'first', 'corrected');
  assert.equal(state.tasks[0].resultHash, hash('corrected'));
  assert.equal(state.tasks[0].status, 'accepted-candidate');
});

test('two failures escalate and guarded resume preserves spent attempts and failure history', () => {
  let state = planTeam(makePlan());
  state = dispatch(state, at(1), 'first', 'dispatch-1', roles[0]);
  state = apply(state, at(2), { type: 'fail', taskId: 'first', dispatchId: 'dispatch-1', reason: 'attempt one' }).state;
  state = dispatch(state, at(3), 'first', 'dispatch-2', roles[0]);
  state = apply(state, at(4), { type: 'fail', taskId: 'first', dispatchId: 'dispatch-2', reason: 'attempt two' }).state;
  assert.equal(state.tasks[0].status, 'escalated');
  const resumed = apply(state, at(5), reviewAction(state, 'resume', 'first', 'resume', { reason: 'Lead reviewer authorizes one bounded retry.' }));
  state = resumed.state;
  assert.equal(state.tasks[0].status, 'pending');
  assert.equal(state.tasks[0].failures, 2);
  assert.deepEqual(state.spentDispatchIds, ['dispatch-1', 'dispatch-2']);
  state = dispatch(state, at(6), 'first', 'dispatch-3', roles[0]);
  assert.equal(state.tasks[0].status, 'running');
});

test('reopening a root invalidates DAG and peer consumers while preserving an independent branch', () => {
  const tasks = [
    { id: 'root', ownerRoleId: roles[0], objective: 'Root.', dependsOn: [] },
    { id: 'a', ownerRoleId: roles[1], objective: 'A.', dependsOn: ['root'] },
    { id: 'b', ownerRoleId: roles[2], objective: 'B.', dependsOn: ['root'] },
    { id: 'c', ownerRoleId: roles[3], objective: 'C.', dependsOn: ['root'] },
    { id: 'd', ownerRoleId: roles[0], objective: 'D.', dependsOn: ['a', 'b'] },
    { id: 'e', ownerRoleId: roles[1], objective: 'E.', dependsOn: ['b', 'c'] },
    { id: 'f', ownerRoleId: roles[2], objective: 'F.', dependsOn: ['d'] },
    { id: 'g', ownerRoleId: roles[3], objective: 'G.', dependsOn: ['d', 'e'] },
    { id: 'h', ownerRoleId: roles[0], objective: 'H.', dependsOn: ['e'] },
    { id: 'i', ownerRoleId: roles[1], objective: 'I.', dependsOn: ['f', 'g', 'h'] },
    { id: 'independent', ownerRoleId: roles[2], objective: 'Independent.', dependsOn: [] },
    { id: 'peer', ownerRoleId: roles[3], objective: 'Peer consumer.', dependsOn: [] }
  ];
  let state = planTeam(makePlan(tasks)), tick = 1;
  state = dispatch(state, at(tick++), 'root', 'dispatch-root', roles[0]);
  state = result(state, at(tick++), 'root', 'dispatch-root', 'root');
  state = apply(state, at(tick++), { type: 'peer-hop', fromTaskId: 'root', toTaskId: 'peer', ...binding(state) }).state;
  state = accept(state, at(tick++), 'root', 'root');
  for (const taskId of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'independent', 'peer']) {
    const owner = tasks.find(task => task.id === taskId).ownerRoleId, dispatchId = `dispatch-${taskId}`;
    state = dispatch(state, at(tick++), taskId, dispatchId, owner);
    state = result(state, at(tick++), taskId, dispatchId, taskId);
    state = accept(state, at(tick++), taskId, taskId);
  }
  assert.equal(state.allCandidatesAccepted, true);
  const spentBefore = state.spentDispatchIds.slice();
  const reopened = apply(state, at(tick++), reviewAction(state, 'reopen', 'root', 'reopen-root', { reason: 'Root evidence changed.' }));
  state = reopened.state;
  assert.equal(state.tasks.find(task => task.id === 'independent').status, 'accepted-candidate');
  assert.equal(state.tasks.find(task => task.id === 'peer').status, 'pending');
  assert.equal(state.tasks.find(task => task.id === 'peer').peerFrom, null);
  assert.equal(state.tasks.filter(task => task.status === 'pending').length, 11);
  assert.deepEqual(state.spentDispatchIds, spentBefore);
  assert.equal(reopened.delta.invalidated.length, 11);
  assert.equal(state.allCandidatesAccepted, false);
  assert.equal(state.runtimeAccepted, false);
});

test('serialized restart is equivalent and structurally impossible states are rejected', () => {
  let state = planTeam(makePlan());
  state = result(dispatch(state, at(1), 'first', 'dispatch-1', roles[0]), at(2), 'first', 'dispatch-1', 'first');
  const restored = validateTeam(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(restored, state);
  assert.equal(Object.isFrozen(restored), true);
  assert.equal(Object.isFrozen(restored.tasks[0]), true);

  const badAccounting = structuredClone(state);
  badAccounting.spentDispatchIds.push('ghost-dispatch');
  assert.throws(() => validateTeam(reseal(badAccounting)), /turn|dispatch.*accounting/i);

  let accepted = accept(state, at(3), 'first', 'first');
  accepted = result(dispatch(accepted, at(4), 'second', 'dispatch-2', roles[3]), at(5), 'second', 'dispatch-2', 'second');
  accepted = accept(accepted, at(6), 'second', 'second');
  const staleChild = structuredClone(accepted);
  Object.assign(staleChild.tasks[0], { status: 'pending', resultHash: null, candidateSummary: null, review: null });
  staleChild.allCandidatesAccepted = false;
  assert.throws(() => validateTeam(reseal(staleChild)), /dependency acceptance invariant/i);
});

test('review accounting rejects one dispatch counted as both failed and currently running', () => {
  const task = { id: 'only', ownerRoleId: roles[0], objective: 'Only task.', dependsOn: [] };
  let state = planTeam(makePlan([task]));
  state = dispatch(state, at(1), 'only', 'attempt-1', roles[0]);
  state = apply(state, at(2), { type: 'fail', taskId: 'only', dispatchId: 'attempt-1', reason: 'First attempt failed.' }).state;
  state = dispatch(state, at(3), 'only', 'attempt-2', roles[0]);
  const impossible = structuredClone(state);
  impossible.spentDispatchIds = ['attempt-2'];
  impossible.turnsUsed = 1;
  assert.throws(() => validateTeam(reseal(impossible)), /accounting|dispatch|failure/i);
});

test('review accounting rejects two accepted candidates backed by one spent dispatch', () => {
  const tasks = [
    { id: 'left', ownerRoleId: roles[0], objective: 'Left.', dependsOn: [] },
    { id: 'right', ownerRoleId: roles[1], objective: 'Right.', dependsOn: [] }
  ];
  let state = planTeam(makePlan(tasks)), tick = 1;
  for (const task of tasks) {
    const dispatchId = `attempt-${task.id}`;
    state = dispatch(state, at(tick++), task.id, dispatchId, task.ownerRoleId);
    state = result(state, at(tick++), task.id, dispatchId, task.id);
    state = accept(state, at(tick++), task.id, task.id);
  }
  const impossible = structuredClone(state);
  impossible.spentDispatchIds = ['attempt-left'];
  impossible.turnsUsed = 1;
  assert.throws(() => validateTeam(reseal(impossible)), /accounting|dispatch|candidate/i);
});

test('review accounting rejects retained peer evidence without a spent peer hop', () => {
  const tasks = [
    { id: 'source', ownerRoleId: roles[0], objective: 'Source.', dependsOn: [] },
    { id: 'consumer', ownerRoleId: roles[1], objective: 'Consumer.', dependsOn: [] }
  ];
  let state = planTeam(makePlan(tasks));
  state = result(dispatch(state, at(1), 'source', 'attempt-source', roles[0]), at(2), 'source', 'attempt-source', 'source');
  state = apply(state, at(3), { type: 'peer-hop', fromTaskId: 'source', toTaskId: 'consumer' }).state;
  const impossible = structuredClone(state);
  impossible.peerHopsUsed = 0;
  impossible.turnsUsed = 1;
  assert.throws(() => validateTeam(reseal(impossible)), /accounting|peer/i);
});

test('delayed independent results remain usable while stale revision, fingerprint, and dispatch replay fail closed', () => {
  const tasks = [
    { id: 'left', ownerRoleId: roles[0], objective: 'Left.', dependsOn: [] },
    { id: 'right', ownerRoleId: roles[1], objective: 'Right.', dependsOn: [] }
  ];
  let state = planTeam(makePlan(tasks));
  state = dispatch(state, at(1), 'left', 'dispatch-left', roles[0]);
  state = dispatch(state, at(2), 'right', 'dispatch-right', roles[1]);
  const fingerprint = state.stateFingerprint;
  assert.throws(() => apply(state, at(3), resultAction(state, 'left', 'wrong-dispatch', 'wrong')), /dispatch binding/);
  assert.throws(() => apply(state, at(3), resultAction(state, 'left', 'dispatch-left', 'left'), { expectedRevision: state.revision - 1 }), /stale state/);
  assert.throws(() => apply(state, at(3), resultAction(state, 'left', 'dispatch-left', 'left'), { expectedStateFingerprint: hash('stale-state') }), /stale state/);
  assert.equal(state.stateFingerprint, fingerprint);
  state = result(state, at(3), 'right', 'dispatch-right', 'right-first');
  state = result(state, at(4), 'left', 'dispatch-left', 'left-delayed');
  state = accept(state, at(5), 'right', 'right');
  state = accept(state, at(6), 'left', 'left');
  assert.equal(state.allCandidatesAccepted, true);
  assert.equal(state.runtimeAccepted, false);
});

test('event replay reproduces exact state and rejects a broken chain or oversized log', () => {
  const plan = makePlan([simpleTasks()[0]]), events = [];
  let state = planTeam(plan);
  for (const [now, actionFactory] of [
    [at(1), current => dispatchAction(current, 'first', 'dispatch-1', roles[0])],
    [at(2), current => resultAction(current, 'first', 'dispatch-1', 'first')],
    [at(3), current => reviewAction(current, 'accept', 'first', 'first')]
  ]) {
    const action = actionFactory(state);
    const event = { expectedRevision: state.revision, expectedStateFingerprint: state.stateFingerprint, now, action };
    events.push(event);
    state = advanceTeam({ schema: 'agent-workbench-advance-input-v1', state, ...event }).state;
  }
  const replayed = replayTeam({ schema: 'agent-workbench-replay-input-v1', plan, events });
  assert.equal(replayed.eventsApplied, 3);
  assert.deepEqual(replayed.state, state);
  assert.equal(replayed.runtimeAccepted, false);
  const broken = structuredClone(events);
  broken[1].expectedRevision = 0;
  assert.throws(() => replayTeam({ schema: 'agent-workbench-replay-input-v1', plan, events: broken }), /stale state/);
  assert.throws(() => replayTeam({ schema: 'agent-workbench-replay-input-v1', plan, events: Array.from({ length: 201 }, () => events[0]) }), /length outside bound/);
});

test('five seeded twelve-task DAG schedules survive bounded serialized restarts', () => {
  function random(seed) {
    let value = seed >>> 0;
    return () => {
      value ^= value << 13; value ^= value >>> 17; value ^= value << 5;
      return (value >>> 0) / 0x100000000;
    };
  }
  for (const seed of [0x13579bdf, 0x2468ace0, 0xdeadbeef, 0x10203040, 0x89abcdef]) {
    const rand = random(seed), tasks = [];
    for (let index = 0; index < 12; index += 1) {
      const possible = tasks.map(task => task.id), dependencyCount = index === 0 ? 0 : Math.min(possible.length, rand() < 0.35 ? 0 : rand() < 0.75 ? 1 : 2);
      const dependsOn = [];
      while (dependsOn.length < dependencyCount) {
        const chosen = possible[Math.floor(rand() * possible.length)];
        if (!dependsOn.includes(chosen)) dependsOn.push(chosen);
      }
      tasks.push({ id: `s${String(index).padStart(2, '0')}`, ownerRoleId: roles[index % roles.length], objective: `Seed ${seed} task ${index}.`, dependsOn });
    }
    let state = planTeam(makePlan(tasks, { teamId: `seed-${seed.toString(16)}` })), tick = 1, completed = 0;
    while (!state.allCandidatesAccepted) {
      const ready = state.tasks.filter(task => task.status === 'pending' && task.dependsOn.every(id => state.tasks.find(item => item.id === id).status === 'accepted-candidate'));
      assert.ok(ready.length > 0, `seed ${seed} must have schedulable work`);
      const selected = ready[Math.floor(rand() * ready.length)], dispatchId = `dispatch-${seed.toString(16)}-${selected.id}`;
      state = dispatch(state, at(tick++), selected.id, dispatchId, selected.ownerRoleId);
      state = result(state, at(tick++), selected.id, dispatchId, `${seed}-${selected.id}`);
      state = accept(state, at(tick++), selected.id, `${seed}-${selected.id}`);
      state = validateTeam(JSON.parse(JSON.stringify(state)));
      completed += 1;
    }
    assert.equal(completed, 12);
    assert.equal(state.revision, 36);
    assert.equal(state.turnsUsed, 12);
    assert.equal(new Set(state.spentDispatchIds).size, 12);
    assert.equal(state.tasks.every(task => task.status === 'accepted-candidate'), true);
    assert.equal(state.runtimeAccepted, false);
  }
});

test('release lab independently proves the 12-task correction, evidence, restart, and replay outcome', () => {
  const imported = spawnSync(process.execPath, ['-e', "require('./examples/release-lab.cjs')"], { cwd: packageRoot, encoding: 'utf8' });
  assert.equal(imported.status, 0, imported.stderr);
  assert.equal(imported.stdout, '');
  assert.equal(imported.stderr, '');

  const report = runReleaseLab(), { plan, events, artifacts, reviews, injections, finalState } = report.evidence;
  assert.equal(plan.tasks.length, 12);
  assert.equal(finalState.tasks.length, 12);
  assert.equal(events.length, 72);
  assert.equal(events.filter(event => event.action.type === 'dispatch').length, 24);
  assert.equal(finalState.spentDispatchIds.length, 24);
  assert.equal(new Set(finalState.spentDispatchIds).size, 24);

  const descendants = new Set(['api-contract']);
  for (let changed = true; changed;) {
    changed = false;
    for (const task of plan.tasks) if (!descendants.has(task.id) && task.dependsOn.some(id => descendants.has(id))) {
      descendants.add(task.id); changed = true;
    }
  }
  const preserved = plan.tasks.map(task => task.id).filter(id => !descendants.has(id));
  assert.equal(descendants.size, 9);
  assert.deepEqual(preserved, ['requirements', 'data-contract', 'interaction-plan']);
  const rebuilt = artifacts.filter(artifact => artifact.content.generation === 2).map(artifact => artifact.content.taskId);
  assert.deepEqual(new Set(rebuilt), descendants);
  assert.equal(rebuilt.length, 9);
  for (const taskId of preserved) {
    const versions = artifacts.filter(artifact => artifact.content.taskId === taskId);
    assert.equal(versions.length, 1);
    assert.equal(versions[0].content.generation, 1);
  }

  const fixtureSource = fs.readFileSync(path.join(packageRoot, 'examples/release-lab.json'), 'utf8');
  assert.equal(plan.sourceBindings[0].sha256, objectHash(fixtureSource));
  for (const artifact of artifacts) {
    assert.equal(artifact.sha256, objectHash(artifact.content));
    assert.match(artifact.path, /^artifacts\/[a-z0-9-]+-[12]-[1-9][0-9]*\.json$/);
  }
  const artifactHashes = new Set(artifacts.map(artifact => artifact.sha256));
  for (const event of events.filter(event => event.action.type === 'result')) assert.equal(artifactHashes.has(event.action.resultHash), true);
  const reviewHashes = new Set(reviews.map(review => objectHash(review)));
  for (const event of events.filter(event => ['accept', 'reject', 'reopen', 'resume'].includes(event.action.type))) {
    assert.equal(reviewHashes.has(event.action.reviewEvidence.sha256), true);
  }

  const rejected = injections.filter(item => item.type === 'candidate-rejected');
  assert.equal(rejected.length, 1);
  const acceptedHashes = new Set(), currentCandidate = new Map(), finalReviewByTask = new Map();
  for (const event of events) {
    const action = event.action;
    if (action.type === 'result') currentCandidate.set(action.taskId, action.resultHash);
    if (action.type === 'reject') currentCandidate.delete(action.taskId);
    if (action.type === 'accept') {
      assert.equal(currentCandidate.has(action.taskId), true);
      acceptedHashes.add(currentCandidate.get(action.taskId));
      finalReviewByTask.set(action.taskId, action.reviewEvidence.sha256);
    }
  }
  assert.equal(acceptedHashes.has(rejected[0].priorResultHash), false);
  assert.notEqual(finalState.tasks.find(task => task.id === rejected[0].taskId).resultHash, rejected[0].priorResultHash);
  for (const task of finalState.tasks) {
    assert.equal(task.status, 'accepted-candidate');
    assert.equal(artifactHashes.has(task.resultHash), true);
    assert.equal(task.review.evidenceSha256, finalReviewByTask.get(task.id));
  }

  const restart = injections.filter(item => item.type === 'serialized-restart');
  assert.deepEqual(restart, [{ type: 'serialized-restart', eventCount: 12 }]);
  const prefix = replayTeam({ schema: 'agent-workbench-replay-input-v1', plan, events: events.slice(0, 12) });
  assert.deepEqual(validateTeam(JSON.parse(JSON.stringify(prefix.state))), prefix.state);
  const replayed = replayTeam(JSON.parse(JSON.stringify({ schema: 'agent-workbench-replay-input-v1', plan, events })));
  assert.deepEqual(replayed.state, finalState);
  assert.equal(replayed.eventsApplied, 72);
  assert.equal(finalState.allCandidatesAccepted, true);
  assert.equal(finalState.runtimeAccepted, false);
});

test('CLI validate, inspect, brief, and replay emit JSON and reject unknown fields from a temporary cwd', () => {
  const { evidence } = runReleaseLab();
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-workbench-cli-'));
  const files = {
    validate: evidence.finalState,
    inspect: { state: evidence.finalState, options: { maxConcurrent: 3 } },
    brief: { state: evidence.finalState, taskId: 'release-review', options: { maxBytes: 16384 } },
    replay: { schema: 'agent-workbench-replay-input-v1', plan: evidence.plan, events: evidence.events }
  };
  function run(command, filename) {
    return spawnSync(process.execPath, [cli, 'team', command, filename], { cwd: temporary, encoding: 'utf8' });
  }
  try {
    for (const [command, input] of Object.entries(files)) fs.writeFileSync(path.join(temporary, `${command}.json`), JSON.stringify(input));
    const expectedSchemas = {
      validate: 'agent-workbench-team-state-v2',
      inspect: 'agent-workbench-team-inspection-v1',
      brief: 'agent-workbench-task-brief-v1',
      replay: 'agent-workbench-replay-result-v1'
    };
    for (const command of Object.keys(files)) {
      const output = run(command, `${command}.json`);
      assert.equal(output.status, 0, output.stderr);
      assert.equal(output.stderr, '');
      assert.equal(JSON.parse(output.stdout).schema, expectedSchemas[command]);

      const invalid = structuredClone(files[command]);
      invalid.unknownField = true;
      const filename = `${command}-unknown.json`;
      fs.writeFileSync(path.join(temporary, filename), JSON.stringify(invalid));
      const rejected = run(command, filename);
      assert.equal(rejected.status, 1);
      assert.equal(rejected.stdout, '');
      const envelope = JSON.parse(rejected.stderr);
      assert.deepEqual({ ok: envelope.ok, code: envelope.code }, { ok: false, code: 'WORKBENCH_INVALID' });
      assert.match(envelope.error, /unsupported field|field count exceeds bound/);
    }
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
