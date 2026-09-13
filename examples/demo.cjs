'use strict';

const { planTeam, advanceTeam } = require('../lib/index.cjs');

// Configure these abstract capabilities to tools available in your own host:
// lead-reviewer -> strongest configured planning/review capability in the native slot.
// native-analyst -> configured analysis or audit capability.
// native-coder -> configured code capability.
// native-small -> configured lightweight formatting or extraction capability.
// external-worker -> configured external coding or research worker.
// Agent Workbench never chooses a vendor model or executes a transport.

const sha = character => character.repeat(64);
let state = planTeam({
  schema: 'agent-workbench-plan-input-v1', teamId: 'release-demo', now: '2026-09-13T12:00:00.000Z', deadlineAt: '2026-09-13T12:25:00.000Z', maxTurns: 8, maxPeerHops: 2,
  sourceBindings: [{ id: 'public-contract', sha256: sha('a') }], acceptance: ['All claims are bound to the named source.', 'A lead reviewer checks each candidate.'],
  tasks: [
    { id: 'research', ownerRoleId: 'workbench-research', objective: 'Collect evidence.', dependsOn: [] },
    { id: 'systems', ownerRoleId: 'workbench-systems', objective: 'Trace the interfaces.', dependsOn: ['research'] },
    { id: 'critic', ownerRoleId: 'workbench-critic', objective: 'Challenge the conclusion.', dependsOn: ['systems'] },
  ],
});

function advance(action, now = '2026-09-13T12:05:00.000Z') {
  const result = advanceTeam({ schema: 'agent-workbench-advance-input-v1', state, expectedRevision: state.revision, expectedStateFingerprint: state.stateFingerprint, now, action });
  state = result.state;
  console.log(JSON.stringify({ revision: result.revision, delta: result.delta, allCandidatesAccepted: state.allCandidatesAccepted, runtimeAccepted: state.runtimeAccepted }));
}
function binding(type, taskId, extra = {}) { return { type, taskId, sourceFingerprint: state.sourceFingerprint, criteriaFingerprint: state.criteriaFingerprint, ...extra }; }
function complete(taskId, roleId, dispatchId, resultHash, evidenceHash) {
  advance(binding('dispatch', taskId, { actorRoleId: roleId, dispatchId }));
  advance(binding('result', taskId, { dispatchId, resultHash, summary: `${taskId} candidate` }));
  advance(binding('accept', taskId, { reviewerCapability: 'lead-reviewer', reviewEvidence: { path: `evidence/${taskId}.json`, sha256: evidenceHash }, coordinatorAttested: true }));
}

complete('research', 'workbench-research', 'dispatch-research', sha('b'), sha('c'));
complete('systems', 'workbench-systems', 'dispatch-systems', sha('d'), sha('e'));
complete('critic', 'workbench-critic', 'dispatch-critic', sha('f'), sha('1'));

console.log(JSON.stringify({ final: { revision: state.revision, statuses: state.tasks.map(task => task.status), allCandidatesAccepted: state.allCandidatesAccepted, runtimeAccepted: state.runtimeAccepted, note: 'Lead-reviewer attestations are evidence-bound coordinator claims, not cryptographic or runtime acceptance.' } }, null, 2));
