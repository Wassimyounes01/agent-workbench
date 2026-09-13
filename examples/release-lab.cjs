'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { planTeam, advanceTeam, validateTeam, replayTeam, inspectTeam, buildTaskBrief } = require('../lib/index.cjs');

const hash = value => crypto.createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const bytes = value => Buffer.byteLength(JSON.stringify(value), 'utf8');

// A deterministic local fault-injection consumer. Artifacts and review records
// are real JSON bytes; worker/model execution and product delivery are simulated.
function runReleaseLab() {
  const source = fs.readFileSync(path.join(__dirname, 'release-lab.json'), 'utf8');
  const plan = JSON.parse(source);
  plan.sourceBindings = [{ id: 'release-requirements', sha256: hash(source) }];
  let state = planTeam(plan), tick = 0, generation = 1, restarted = false;
  const events = [], artifacts = [], reviews = [], measurements = [], injections = [], waves = [];
  const attempts = new Map();
  const now = () => new Date(Date.parse(plan.now) + (++tick * 1000)).toISOString();
  function transition(action) {
    const event = { expectedRevision: state.revision, expectedStateFingerprint: state.stateFingerprint, now: now(), action };
    const result = advanceTeam({ schema: 'agent-workbench-advance-input-v1', state, ...event });
    events.push(event); state = result.state;
    return result;
  }
  function binding(type, taskId, extra = {}) {
    return { type, taskId, sourceFingerprint: state.sourceFingerprint, criteriaFingerprint: state.criteriaFingerprint, ...extra };
  }
  function reviewAction(type, taskId, evidence, reason) {
    const action = binding(type, taskId, {
      actorRoleId: 'lead-reviewer', reviewerCapability: 'lead-reviewer', coordinatorAttested: true,
      reviewEvidence: { path: `evidence/${taskId}-${reviews.length}.json`, sha256: hash(evidence) },
    });
    if (reason) action.reason = reason;
    return action;
  }
  function independentCheck(artifact, task) {
    assert.equal(artifact.taskId, task.id);
    assert.equal(artifact.sourceFingerprint, state.sourceFingerprint);
    assert.equal(artifact.criteriaFingerprint, state.criteriaFingerprint);
    assert.deepEqual(artifact.inputs, task.dependsOn.map(id => {
      const dependency = state.tasks.find(item => item.id === id);
      assert.equal(dependency.status, 'accepted-candidate');
      return { id, resultHash: dependency.resultHash };
    }));
    return { schema: 'release-lab-fixture-review-v1', taskId: task.id, candidateHash: hash(artifact), checks: ['task identity', 'source identity', 'acceptance identity', 'all dependency result hashes'], passed: true, reviewerKind: 'deterministic-test-fixture', modelRan: false };
  }
  function recordBrief(task) {
    const brief = buildTaskBrief(state, task.id, { maxBytes: 16384 });
    assert.equal(brief.ok, true);
    assert.deepEqual(brief.sourceBindings, state.sourceBindings);
    assert.deepEqual(brief.acceptance, state.acceptance);
    assert.equal(brief.sourceFingerprint, state.sourceFingerprint);
    assert.equal(brief.criteriaFingerprint, state.criteriaFingerprint);
    assert.equal(brief.task.objective, task.objective);
    assert.equal(brief.task.ownerRoleId, task.ownerRoleId);
    assert.equal(brief.deadlineAt, state.deadlineAt);
    for (const dependency of brief.dependencies) {
      const original = state.tasks.find(item => item.id === dependency.id);
      assert.equal(dependency.resultHash, original.resultHash);
      assert.equal(dependency.candidateSummary, original.candidateSummary);
      assert.equal(dependency.review.evidenceSha256, original.review.evidenceSha256);
    }
    const { bytes: declared, ...payload } = brief;
    assert.equal(declared, bytes(payload));
    measurements.push({ taskId: task.id, generation, fullStateBytes: bytes(state), briefBytes: declared, requiredEvidenceRetained: true });
  }
  function finishRunning(task) {
    const attempt = attempts.get(task.id);
    if (generation === 1 && task.id === 'backend' && attempt <= 2) {
      const failedId = task.dispatchId;
      transition(binding('fail', task.id, { dispatchId: failedId, reason: 'Injected bounded backend failure.' }));
      injections.push({ type: 'worker-failure', taskId: task.id, attempt, status: state.tasks.find(item => item.id === task.id).status });
      assert.throws(() => advanceTeam({ schema: 'agent-workbench-advance-input-v1', state, expectedRevision: state.revision, expectedStateFingerprint: state.stateFingerprint, now: state.updatedAt, action: binding('result', task.id, { dispatchId: failedId, resultHash: hash('late'), summary: 'Late failed worker result.' }) }), /dispatch binding/);
      injections.push({ type: 'late-result-rejected', taskId: task.id, dispatchId: failedId });
      return;
    }
    const artifact = {
      schema: 'release-lab-artifact-v1', taskId: task.id, generation, objective: task.objective,
      sourceFingerprint: state.sourceFingerprint, criteriaFingerprint: state.criteriaFingerprint,
      inputs: task.dependsOn.map(id => ({ id, resultHash: state.tasks.find(item => item.id === id).resultHash })),
      output: `${task.id}: deterministic release-readiness fixture, generation ${generation}`,
    };
    const rejectedDraft = generation === 1 && task.id === 'frontend' && attempt === 1;
    if (rejectedDraft) artifact.sourceFingerprint = hash('wrong-source');
    artifacts.push({ path: `artifacts/${task.id}-${generation}-${attempt}.json`, sha256: hash(artifact), content: artifact });
    transition(binding('result', task.id, { dispatchId: task.dispatchId, resultHash: hash(artifact), summary: artifact.output }));
    if (rejectedDraft) {
      assert.throws(() => independentCheck(artifact, task));
      const evidence = { taskId: task.id, candidateHash: hash(artifact), passed: false, finding: 'Wrong source identity in candidate content.', reviewerKind: 'deterministic-test-fixture' };
      reviews.push(evidence);
      transition(reviewAction('reject', task.id, evidence, evidence.finding));
      injections.push({ type: 'candidate-rejected', taskId: task.id, priorResultHash: hash(artifact) });
    } else {
      const evidence = independentCheck(artifact, task); reviews.push(evidence);
      transition(reviewAction('accept', task.id, evidence));
    }
  }
  function drive() {
    for (let cycle = 0; !state.allCandidatesAccepted && cycle < 100; cycle += 1) {
      const escalated = state.tasks.filter(task => task.status === 'escalated');
      for (const task of escalated) {
        const evidence = { taskId: task.id, finding: 'Two fixture failures diagnosed; authorize one new bounded attempt.', reviewerKind: 'deterministic-test-fixture', failuresPreserved: task.failures };
        reviews.push(evidence); transition(reviewAction('resume', task.id, evidence, evidence.finding));
        injections.push({ type: 'reviewed-resume', taskId: task.id });
      }
      const inspection = inspectTeam(state, { maxConcurrent: 3 });
      waves.push({ generation, ready: inspection.schedule.map(task => task.id), running: inspection.running.map(task => task.id), remainingTurns: inspection.remaining.turns });
      for (const ready of inspection.schedule) {
        const task = state.tasks.find(item => item.id === ready.id);
        recordBrief(task);
        const attempt = (attempts.get(task.id) || 0) + 1; attempts.set(task.id, attempt);
        transition(binding('dispatch', task.id, { actorRoleId: task.ownerRoleId, dispatchId: `${task.id}-g${generation}-a${attempt}` }));
      }
      const running = state.tasks.filter(task => task.status === 'running');
      assert.ok(running.length > 0, 'No work available before all candidates are accepted.');
      for (const task of running) finishRunning(task);
      if (!restarted && events.length >= 12) {
        const journal = JSON.parse(JSON.stringify({ schema: 'agent-workbench-replay-input-v1', plan, events }));
        const replayed = replayTeam(journal);
        assert.equal(replayed.state.stateFingerprint, state.stateFingerprint);
        state = validateTeam(JSON.parse(JSON.stringify(replayed.state))); restarted = true;
        injections.push({ type: 'serialized-restart', eventCount: events.length });
      }
    }
    assert.equal(state.allCandidatesAccepted, true);
  }
  drive();
  const beforeCorrection = state;
  const unaffectedIds = ['requirements', 'data-contract', 'interaction-plan'];
  const unaffected = unaffectedIds.map(id => state.tasks.find(task => task.id === id));
  const finding = { taskId: 'api-contract', finding: 'Injected upstream correction requires regenerating affected outputs.', reviewerKind: 'deterministic-test-fixture' };
  reviews.push(finding);
  const correction = transition(reviewAction('reopen', 'api-contract', finding, finding.finding));
  assert.equal(correction.delta.invalidated.length, 9);
  for (const task of unaffected) assert.deepEqual(state.tasks.find(item => item.id === task.id), task);
  assert.equal(state.allCandidatesAccepted, false);
  injections.push({ type: 'upstream-correction', invalidatedTasks: correction.delta.invalidated.map(item => item.taskId), independentTasksPreserved: unaffectedIds });
  assert.throws(() => advanceTeam({ schema: 'agent-workbench-advance-input-v1', state, expectedRevision: beforeCorrection.revision, expectedStateFingerprint: beforeCorrection.stateFingerprint, now: state.updatedAt, action: binding('dispatch', 'api-contract', { actorRoleId: 'workbench-systems', dispatchId: 'stale-dispatch' }) }), /stale/);
  injections.push({ type: 'stale-state-rejected' });
  generation = 2; drive();
  const replayInput = { schema: 'agent-workbench-replay-input-v1', plan, events };
  const replayed = replayTeam(JSON.parse(JSON.stringify(replayInput)));
  assert.equal(replayed.state.stateFingerprint, state.stateFingerprint);
  const corrupted = JSON.parse(JSON.stringify(replayInput));
  corrupted.events[3].expectedStateFingerprint = hash('broken-chain');
  assert.throws(() => replayTeam(corrupted), /stale/);
  assert.equal(state.runtimeAccepted, false);
  assert.equal(state.turnsUsed, 24);
  const fullStateBytes = measurements.reduce((total, item) => total + item.fullStateBytes, 0);
  const briefBytes = measurements.reduce((total, item) => total + item.briefBytes, 0);
  const summary = {
    schema: 'agent-workbench-release-lab-v1', passed: true,
    tasks: state.tasks.length, dispatches: state.spentDispatchIds.length, events: events.length,
    acceptedCandidates: state.tasks.filter(task => task.status === 'accepted-candidate').length,
    injectedFaultChecks: injections.length, restarted, replayMatches: true,
    independentBranchesPreserved: unaffectedIds.length, invalidatedAndRebuilt: 9,
    allCandidatesAccepted: state.allCandidatesAccepted, runtimeAccepted: false,
    contextMeasurement: { samples: measurements.length, fullStateBytes, briefBytes, reductionPercent: Math.round((1 - briefBytes / fullStateBytes) * 10000) / 100, requiredEvidenceRetained: true, metric: 'JSON UTF-8 bytes on this deterministic fixture; not billed tokens or membership savings' },
    limitations: ['Local deterministic fault injection; no AI worker/model or live product deployment ran.', 'Review records are checked fixture data, not authenticated human/model identity.', 'Replay validates the supplied chain, not a remote durable queue or trusted latest-state store.'],
  };
  return { summary, evidence: { plan, events, artifacts, reviews, measurements, injections, waves, finalState: state } };
}

if (require.main === module) {
  if (process.argv.slice(2).some(arg => arg !== '--full') || process.argv.slice(2).length > 1) throw new TypeError('usage: node examples/release-lab.cjs [--full]');
  const result = runReleaseLab();
  process.stdout.write(JSON.stringify(process.argv.includes('--full') ? result : result.summary, null, 2) + '\n');
}
module.exports = { runReleaseLab };
