'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { listRoles, routeTask, selectCapability, selectBrowserFeature, buildPublicHandoff } = require('../lib/index.cjs');

const slots = () => ({ external: { state: 'ready', busy: false, capabilities: ['external-worker'] }, native: { state: 'ready', running: 0, capacity: 2, capabilities: ['lead-reviewer', 'native-analyst', 'native-coder', 'native-small'] } });
const route = (extra = {}) => ({ schema: 'agent-workbench-route-input-v1', requestId: 'request-1', roleId: 'workbench-research', objective: 'Inspect the bounded input.', inputClass: 'public', workType: 'research', globalPause: false, externalBusy: false, readiness: { observedAt: '2026-09-13T12:00:00.000Z', now: '2026-09-13T12:01:00.000Z', appReady: true, quota: 'ready', humanStartedOnly: true }, sources: ['https://example.com/release'], selection: { complexity: 'small', deterministic: false, priorFailures: 0, accountSlots: slots() }, ...extra });
const capability = (extra = {}) => ({ kind: 'code', complexity: 'medium', requiresHostTools: false, deterministic: false, priorFailures: 0, globalPause: false, externalBusy: false, accountSlots: slots(), acceptance: ['Preserve the contract.'], ...extra });

test('lists four neutral role and catalog identifiers', () => {
  const out = listRoles(); assert.equal(out.roles.length, 4); assert.deepEqual(out.roles.map(item => item.catalogId), ['research', 'systems', 'design', 'critic']); assert.equal(out.finalReviewerCapability, 'lead-reviewer');
});
test('eligible public research prepares a bounded handoff without dispatch', () => {
  const out = routeTask(route()); assert.equal(out.transport, 'public-browser-handoff'); assert.equal(out.executed, false); assert.equal(out.handoff.dispatched, false); assert.match(out.handoff.prompt, /example\.com/);
});
test('all four roles can receive eligible public browser work', () => {
  for (const roleId of ['workbench-research', 'workbench-systems', 'workbench-design', 'workbench-critic']) assert.equal(routeTask(route({ roleId, workType: 'browser' })).status, 'prepared');
});
test('public code uses the explicit external capability slot', () => {
  const out = routeTask(route({ roleId: 'workbench-systems', workType: 'code', sources: [] })); assert.equal(out.selection.selected.capabilityId, 'external-worker'); assert.equal(out.requiresSourceBindings, true);
});
test('private input cannot consume external quota and selects native analysis', () => {
  const out = routeTask(route({ inputClass: 'private', roleId: 'workbench-critic', workType: 'audit', sources: [] })); assert.equal(out.selection.selected.capabilityId, 'native-analyst'); assert.equal(out.selection.accountSlots.external.state, 'unavailable');
});
test('private input waits when native capability is unavailable', () => {
  const accountSlots = slots(); accountSlots.native.state = 'unknown'; const out = routeTask(route({ inputClass: 'private', workType: 'code', sources: [], selection: { complexity: 'small', deterministic: false, priorFailures: 0, accountSlots } })); assert.equal(out.status, 'wait'); assert.equal(out.transport, null);
});
test('stale, paused, busy, and unknown quota public gates fail closed', () => {
  assert.equal(routeTask(route({ readiness: { ...route().readiness, now: '2026-09-13T12:06:00.001Z' } })).status, 'wait');
  assert.equal(routeTask(route({ globalPause: true })).status, 'wait');
  assert.equal(routeTask(route({ externalBusy: true })).status, 'wait');
  assert.equal(routeTask(route({ readiness: { ...route().readiness, quota: 'unknown' } })).status, 'wait');
  const accountSlots = slots(); accountSlots.external.state = 'unknown'; assert.equal(routeTask(route({ selection: { complexity: 'small', deterministic: false, priorFailures: 0, accountSlots } })).status, 'wait');
});
test('two failed public attempts stop for lead-reviewer diagnosis', () => {
  const out = routeTask(route({ selection: { complexity: 'small', deterministic: false, priorFailures: 2, accountSlots: slots() } })); assert.equal(out.status, 'wait'); assert.match(out.reason, /lead-reviewer/);
});
test('browser selector requires caller-attested human start', () => {
  const out = selectBrowserFeature({ task: 'research', globalPause: false, appReady: true, quota: 'ready', humanStartedOnly: 'unknown' }); assert.equal(out.status, 'wait'); assert.equal(out.autostart, false);
});
test('public handoff rejects credentials and private hosts', () => {
  const base = { requestId: 'public-1', objective: 'Inspect.', sources: ['https://example.com'], acceptance: ['Cite evidence.'], stopCondition: 'Stop.', timeBoundMinutes: 5 };
  assert.throws(() => buildPublicHandoff({ ...base, sources: ['https://user:pass@example.com'] }), /public HTTPS/);
  assert.throws(() => buildPublicHandoff({ ...base, sources: ['https://127.0.0.1'] }), /public host/);
  for (const url of ['https://[::1]', 'https://[fc00::1]', 'https://[fe80::1]', 'https://[2001:db8::1]', 'https://[::ffff:127.0.0.1]', 'https://localhost.', 'https://sub.localhost.', 'https://printer.local.', 'https://localhost..', 'https://example.com..']) assert.throws(() => buildPublicHandoff({ ...base, sources: [url] }), /public host/);
  assert.equal(buildPublicHandoff({ ...base, sources: ['https://example.com.'] }).status, 'prepared');
});
test('route objective bound leaves room for every role wrapper', () => {
  for (const roleId of ['workbench-research', 'workbench-systems', 'workbench-design', 'workbench-critic']) assert.equal(routeTask(route({ roleId, objective: 'x'.repeat(500) })).status, 'prepared');
  assert.throws(() => routeTask(route({ objective: 'x'.repeat(501) })), /invalid string/);
});
test('review and repeated failures never downgrade from lead reviewer', () => {
  assert.equal(selectCapability(capability({ kind: 'review' })).selected.capabilityId, 'lead-reviewer'); assert.equal(selectCapability(capability({ priorFailures: 2 })).selected.capabilityId, 'lead-reviewer');
});
test('large code is lead-reviewed and deterministic work stays local', () => {
  assert.equal(selectCapability(capability({ complexity: 'large' })).selected.capabilityId, 'lead-reviewer'); assert.equal(selectCapability(capability({ deterministic: true })).action, 'local');
});
test('explicit slot capacity and global pause are honored', () => {
  const full = slots(); full.native.running = 2; full.external.state = 'unavailable'; assert.equal(selectCapability(capability({ accountSlots: full })).action, 'wait'); assert.equal(selectCapability(capability({ globalPause: true })).action, 'wait');
});
test('non-string role identifiers and accessors are rejected without coercion', () => {
  let calls = 0; const roleId = { toString() { calls += 1; return 'workbench-research'; } }; assert.throws(() => routeTask(route({ roleId })), /unknown role/); assert.equal(calls, 0);
  const input = route(); Object.defineProperty(input, 'roleId', { get() { calls += 1; return 'workbench-research'; } }); assert.throws(() => routeTask(input), /accessor/); assert.equal(calls, 0);
});
test('proxies and over-limit capability arrays are rejected before traversal', () => {
  assert.throws(() => routeTask(new Proxy(route(), {})), /proxy/); const accountSlots = slots(); accountSlots.native.capabilities = Array(100000); assert.throws(() => routeTask(route({ selection: { complexity: 'small', deterministic: false, priorFailures: 0, accountSlots } })), /bound/);
});
test('worker prompt contains the fixed role acceptance criteria', () => {
  const out = routeTask(route({ workType: 'code', sources: [] })); for (const criterion of out.role.acceptance) assert.match(out.packetTemplate.prompt, new RegExp(criterion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});
