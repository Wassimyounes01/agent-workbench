'use strict';

const { fields, array, text, identifier, instant } = require('./validation.cjs');
const { selectCapability } = require('./lineup.cjs');
const { selectBrowserFeature, buildPublicHandoff } = require('./browser-features.cjs');

const ROUTE_KEYS = new Set(['schema', 'requestId', 'roleId', 'objective', 'inputClass', 'workType', 'globalPause', 'externalBusy', 'readiness', 'sources', 'selection']);
const READINESS_KEYS = new Set(['observedAt', 'now', 'appReady', 'quota', 'humanStartedOnly']);
const SELECTION_KEYS = new Set(['complexity', 'deterministic', 'priorFailures', 'accountSlots']);
const SLOT_KEYS = new Set(['external', 'native']);
const EXTERNAL_KEYS = new Set(['state', 'busy', 'capabilities']);
const NATIVE_KEYS = new Set(['state', 'running', 'capacity', 'capabilities']);
const WORK_TYPES = new Set(['research', 'browser', 'code', 'audit']);
const INPUT_CLASSES = new Set(['public', 'private']);
const FRESH_MS = 5 * 60 * 1000;

const ROLES = Object.freeze({
  'workbench-research': Object.freeze({ roleId: 'workbench-research', catalogId: 'research', name: 'Workbench Research', purpose: 'Collect bounded public evidence and state uncertainty.', acceptance: Object.freeze(['Cite each material finding to a bound source.', 'Separate observed facts, inferences, and unresolved gaps.', 'Stop within 10 minutes and return a compact candidate result.']), output: 'findings, source pointers, inferences, counterevidence, and gaps' }),
  'workbench-systems': Object.freeze({ roleId: 'workbench-systems', catalogId: 'systems', name: 'Workbench Systems', purpose: 'Trace bounded dependencies, interfaces, invariants, and failure paths.', acceptance: Object.freeze(['Name the inspected interfaces and dependency edges.', 'Tie each risk or proposal to bound evidence and an applicable check.', 'Stop within 10 minutes without changing runtime authority.']), output: 'interfaces, dependency edges, invariants, risks, checks, and gaps' }),
  'workbench-design': Object.freeze({ roleId: 'workbench-design', catalogId: 'design', name: 'Workbench Design', purpose: 'Inspect bounded public UX and content evidence for concrete user-facing issues.', acceptance: Object.freeze(['Identify the surface, viewport or context, and user impact.', 'Return at most five prioritized observations with bound evidence.', 'Use read-only interactions and stop within 10 minutes.']), output: 'surfaces checked, prioritized observations, evidence, and gaps' }),
  'workbench-critic': Object.freeze({ roleId: 'workbench-critic', catalogId: 'critic', name: 'Workbench Critic', purpose: 'Challenge candidate claims with counterexamples and missing evidence.', acceptance: Object.freeze(['Test the strongest claim against at least one counterexample or boundary.', 'Identify unsupported conclusions and the evidence needed to resolve them.', 'Return critique candidates within 10 minutes; do not grant final acceptance.']), output: 'claims challenged, counterexamples, missing evidence, and residual risk' }),
});

function roleView(role) { return { roleId: role.roleId, catalogId: role.catalogId, name: role.name, purpose: role.purpose, timeBoundMinutes: 10, acceptance: role.acceptance.slice() }; }
function listRoles() { return { schema: 'agent-workbench-role-list-v1', roles: Object.values(ROLES).map(roleView), plannerCapability: 'lead-reviewer', finalReviewerCapability: 'lead-reviewer', runtimeAuthority: false }; }
function wait(requestId, role, reason, gate = null) { return { schema: 'agent-workbench-route-v1', requestId, role: roleView(role), status: 'wait', transport: null, reason, gate, executed: false, coordinatorActionRequired: true, candidateOnly: true, runtimeAuthority: false }; }
function rolePrompt(role, objective) { return [
  `Role: ${role.name}.`, role.purpose, `Objective: ${objective}`, 'Use only coordinator-bound sources. Avoid global scans and nested delegation beyond the assigned budget.',
  'Do not send messages, deploy, publish, purchase, change accounts, or write to external systems.', `Acceptance:\n- ${role.acceptance.join('\n- ')}`,
  `Return ${role.output}. Results are candidates for local verification and lead-reviewer assessment, not approvals.`,
].join('\n'); }

function copySlots(value) {
  const slots = fields(value, 'selection.accountSlots', SLOT_KEYS);
  const external = fields(slots.get('external'), 'selection.accountSlots.external', EXTERNAL_KEYS);
  const native = fields(slots.get('native'), 'selection.accountSlots.native', NATIVE_KEYS);
  return {
    external: { state: external.get('state'), busy: external.get('busy'), capabilities: array(external.get('capabilities'), 'selection.accountSlots.external.capabilities', 5).slice() },
    native: { state: native.get('state'), running: native.get('running'), capacity: native.get('capacity'), capabilities: array(native.get('capabilities'), 'selection.accountSlots.native.capabilities', 5).slice() },
  };
}

function routeTask(input) {
  const source = fields(input, 'input', ROUTE_KEYS);
  if (source.get('schema') !== 'agent-workbench-route-input-v1') throw new TypeError('input.schema: invalid');
  const requestId = identifier(source.get('requestId'), 'input.requestId');
  const roleId = source.get('roleId');
  if (typeof roleId !== 'string' || !Object.hasOwn(ROLES, roleId)) throw new TypeError('input.roleId: unknown role');
  const role = ROLES[roleId], objective = text(source.get('objective'), 'input.objective', 500);
  const inputClass = source.get('inputClass'), workType = source.get('workType');
  if (!INPUT_CLASSES.has(inputClass) || !WORK_TYPES.has(workType)) throw new TypeError('input class/work type: invalid');
  if (typeof source.get('globalPause') !== 'boolean' || typeof source.get('externalBusy') !== 'boolean') throw new TypeError('input pause/busy: boolean required');
  const globalPause = source.get('globalPause'), externalBusy = source.get('externalBusy');
  const sources = array(source.get('sources'), 'input.sources', 5);
  const readiness = fields(source.get('readiness'), 'input.readiness', READINESS_KEYS);
  const observed = instant(readiness.get('observedAt'), 'input.readiness.observedAt'), now = instant(readiness.get('now'), 'input.readiness.now');
  if (now.milliseconds < observed.milliseconds) throw new TypeError('input.readiness: observedAt is in the future');
  const selection = fields(source.get('selection'), 'input.selection', SELECTION_KEYS);
  const slots = copySlots(selection.get('accountSlots'));
  selectCapability({ kind: 'research', complexity: selection.get('complexity'), requiresHostTools: false, deterministic: true, priorFailures: selection.get('priorFailures'), globalPause: false, externalBusy: false, accountSlots: slots, acceptance: role.acceptance.slice() });

  if (inputClass === 'public' && (workType === 'browser' || workType === 'research')) {
    if (!sources.length) throw new TypeError('input.sources: public browser/research route requires a source');
    if (globalPause) return wait(requestId, role, 'global pause');
    if (selection.get('priorFailures') >= 2) return wait(requestId, role, 'two prior failures require lead-reviewer diagnosis');
    if (externalBusy || slots.external.busy) return wait(requestId, role, 'external slot busy');
    if (slots.external.state !== 'ready') return wait(requestId, role, `external slot=${slots.external.state}`);
    if (now.milliseconds - observed.milliseconds > FRESH_MS) return wait(requestId, role, 'readiness observation is stale', { maximumAgeMs: FRESH_MS });
    const gate = selectBrowserFeature({ task: workType, globalPause, appReady: readiness.get('appReady'), quota: readiness.get('quota'), humanStartedOnly: readiness.get('humanStartedOnly') });
    if (gate.status !== 'eligible') return wait(requestId, role, gate.reason, gate);
    const handoff = buildPublicHandoff({ requestId, objective: `${role.name}. Objective: ${objective} Return ${role.output}.`, sources, acceptance: role.acceptance.slice(), stopCondition: 'Stop at 10 minutes or when the candidate output is complete.', timeBoundMinutes: 10 });
    return { schema: 'agent-workbench-route-v1', requestId, role: roleView(role), status: 'prepared', transport: 'public-browser-handoff', reason: gate.reason, gate, handoff, executed: false, coordinatorActionRequired: true, requiresPlanRegistration: true, requiresSourceBindings: false, candidateOnly: true, runtimeAuthority: false };
  }
  if (sources.length) throw new TypeError('input.sources: bind non-browser sources through the coordinator');
  if (inputClass === 'private') slots.external = { ...slots.external, state: 'unavailable', capabilities: [] };
  const kind = workType === 'code' ? 'code' : workType === 'research' ? 'research' : 'audit';
  const selectorInput = { kind, complexity: selection.get('complexity'), requiresHostTools: workType === 'browser', deterministic: selection.get('deterministic'), priorFailures: selection.get('priorFailures'), globalPause, externalBusy, accountSlots: slots, acceptance: role.acceptance.slice() };
  const selected = selectCapability(selectorInput);
  if (selected.action === 'wait') return wait(requestId, role, selected.reason, selected);
  return { schema: 'agent-workbench-route-v1', requestId, role: roleView(role), status: 'prepared', transport: selected.action, reason: selected.reason, selection: selected, packetTemplate: { id: requestId, task: objective, prompt: rolePrompt(role, objective), kind, capabilitySelection: selectorInput }, executed: false, coordinatorActionRequired: true, requiresPlanRegistration: true, requiresSourceBindings: true, candidateOnly: true, runtimeAuthority: false };
}

module.exports = { listRoles, routeTask, ROLE_IDS: Object.freeze(Object.keys(ROLES)) };
