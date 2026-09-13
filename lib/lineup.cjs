'use strict';

const { fields, array, text, integer } = require('./validation.cjs');

const CAPABILITIES = new Set(['lead-reviewer', 'native-analyst', 'native-coder', 'native-small', 'external-worker']);
const KINDS = new Set(['plan', 'review', 'code', 'test', 'refactor', 'audit', 'synthesis', 'extract', 'format', 'research']);
const COMPLEXITIES = new Set(['small', 'medium', 'large']);
const STATES = new Set(['ready', 'cooldown', 'unavailable', 'unknown']);
const INPUT_KEYS = new Set(['kind', 'complexity', 'requiresHostTools', 'deterministic', 'priorFailures', 'globalPause', 'externalBusy', 'accountSlots', 'acceptance']);
const SLOT_KEYS = new Set(['external', 'native']);
const EXTERNAL_KEYS = new Set(['state', 'busy', 'capabilities']);
const NATIVE_KEYS = new Set(['state', 'running', 'capacity', 'capabilities']);

function capabilityList(value, label) {
  const result = array(value, label, 5).map((entry, index) => {
    if (typeof entry !== 'string' || !CAPABILITIES.has(entry)) throw new TypeError(`${label}[${index}]: invalid capability`);
    return entry;
  });
  if (new Set(result).size !== result.length) throw new TypeError(`${label}: duplicate capability`);
  return result;
}

function normalizeSlots(value) {
  const slots = fields(value, 'accountSlots', SLOT_KEYS);
  const externalFields = fields(slots.get('external'), 'accountSlots.external', EXTERNAL_KEYS);
  const nativeFields = fields(slots.get('native'), 'accountSlots.native', NATIVE_KEYS);
  const state = (item, label) => {
    if (typeof item !== 'string' || !STATES.has(item)) throw new TypeError(`${label}: invalid state`);
    return item;
  };
  if (typeof externalFields.get('busy') !== 'boolean') throw new TypeError('accountSlots.external.busy: boolean required');
  const running = integer(nativeFields.get('running'), 'accountSlots.native.running', 0, 4);
  const capacity = integer(nativeFields.get('capacity'), 'accountSlots.native.capacity', 1, 4);
  if (running > capacity) throw new TypeError('accountSlots.native.running: exceeds capacity');
  return {
    external: { state: state(externalFields.get('state'), 'accountSlots.external.state'), busy: externalFields.get('busy'), capabilities: capabilityList(externalFields.get('capabilities'), 'accountSlots.external.capabilities') },
    native: { state: state(nativeFields.get('state'), 'accountSlots.native.state'), running, capacity, capabilities: capabilityList(nativeFields.get('capabilities'), 'accountSlots.native.capabilities') },
  };
}

function copySlots(slots) {
  return { external: { ...slots.external, capabilities: slots.external.capabilities.slice() }, native: { ...slots.native, capabilities: slots.native.capabilities.slice() } };
}

function preference(ctx) {
  if (ctx.kind === 'plan' || ctx.kind === 'review' || ctx.priorFailures >= 2) return ['lead-reviewer'];
  if (ctx.deterministic) return ['local-tools'];
  if (ctx.complexity === 'large' && ['code', 'test', 'refactor'].includes(ctx.kind)) return ['lead-reviewer'];
  if (ctx.requiresHostTools || ['audit', 'synthesis'].includes(ctx.kind)) return ['native-analyst', 'lead-reviewer'];
  if (['code', 'test', 'refactor'].includes(ctx.kind)) return ['external-worker', 'native-coder', 'native-analyst', 'lead-reviewer'];
  if (['extract', 'format'].includes(ctx.kind) && ctx.complexity === 'small') return ['native-small', 'external-worker', 'native-analyst', 'lead-reviewer'];
  if (ctx.kind === 'research') return ['external-worker', 'native-analyst', 'lead-reviewer'];
  return ['lead-reviewer'];
}

function eligible(id, ctx, reasons) {
  if (id === 'local-tools') return true;
  if (id === 'external-worker') {
    if (ctx.requiresHostTools) { reasons.push('external worker requires unavailable host tools'); return false; }
    if (ctx.externalBusy || ctx.slots.external.busy) { reasons.push('external slot busy'); return false; }
    if (ctx.slots.external.state !== 'ready') { reasons.push(`external slot=${ctx.slots.external.state}`); return false; }
    if (!ctx.slots.external.capabilities.includes(id)) { reasons.push('external capability absent'); return false; }
    return true;
  }
  if (ctx.slots.native.state !== 'ready') { reasons.push(`native slot=${ctx.slots.native.state}`); return false; }
  if (ctx.slots.native.running >= ctx.slots.native.capacity) { reasons.push('native capacity exhausted'); return false; }
  if (!ctx.slots.native.capabilities.includes(id)) { reasons.push(`${id} capability absent`); return false; }
  return true;
}

function selectCapability(input) {
  const source = fields(input, 'input', INPUT_KEYS);
  const kind = source.get('kind'), complexity = source.get('complexity');
  if (typeof kind !== 'string' || !KINDS.has(kind)) throw new TypeError('input.kind: invalid');
  if (typeof complexity !== 'string' || !COMPLEXITIES.has(complexity)) throw new TypeError('input.complexity: invalid');
  for (const key of ['requiresHostTools', 'deterministic', 'globalPause', 'externalBusy']) if (typeof source.get(key) !== 'boolean') throw new TypeError(`input.${key}: boolean required`);
  const priorFailures = integer(source.get('priorFailures'), 'input.priorFailures', 0, 10);
  const acceptance = array(source.get('acceptance'), 'input.acceptance', 10, 1).map((entry, index) => text(entry, `input.acceptance[${index}]`, 500));
  const slots = normalizeSlots(source.get('accountSlots'));
  const result = (selected, reason) => ({
    schema: 'agent-workbench-capability-selection-v1', selected: selected === null ? null : { capabilityId: selected, transport: selected === 'local-tools' ? 'local' : selected === 'external-worker' ? 'external-worker' : 'host-collaboration' },
    action: selected === null ? 'wait' : selected === 'local-tools' ? 'local' : selected === 'external-worker' ? 'external-worker' : 'host-collaboration', reason,
    acceptance: acceptance.slice(), accountSlots: copySlots(slots), qualityGate: { reviewerCapability: 'lead-reviewer', testsRequired: true, reviewRequired: true }, executed: false, estimatedSavings: null,
  });
  if (source.get('globalPause')) return result(null, 'global pause');
  const ctx = { kind, complexity, requiresHostTools: source.get('requiresHostTools'), deterministic: source.get('deterministic'), priorFailures, externalBusy: source.get('externalBusy'), slots };
  const reasons = [];
  for (const id of preference(ctx)) if (eligible(id, ctx, reasons)) return result(id, `selected ${id}: task fit and explicit slot eligibility`);
  return result(null, `all candidates unavailable (${[...new Set(reasons)].join('; ') || 'no eligible capability'})`);
}

module.exports = { selectCapability, CAPABILITY_IDS: Object.freeze([...CAPABILITIES]) };
