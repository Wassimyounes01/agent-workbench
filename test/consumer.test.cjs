'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..'), cli = path.join(root, 'bin/workbench.cjs');
test('package has no runtime dependencies and exports the documented API', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')), api = require('../lib/index.cjs'); assert.equal(pkg.dependencies, undefined); assert.deepEqual(['listRoles', 'selectCapability', 'selectBrowserFeature', 'buildPublicHandoff', 'routeTask', 'planTeam', 'advanceTeam'].every(key => typeof api[key] === 'function'), true);
});
test('CLI list writes one JSON document', () => {
  const out = spawnSync(process.execPath, [cli, 'team', 'list'], { cwd: root, encoding: 'utf8' }); assert.equal(out.status, 0); assert.equal(JSON.parse(out.stdout).roles.length, 4); assert.equal(out.stderr, '');
});
test('CLI routes each shipped consumer example', () => {
  for (const file of ['route-public.json', 'route-code.json', 'route-private.json']) { const out = spawnSync(process.execPath, [cli, 'team', 'route', `examples/${file}`], { cwd: root, encoding: 'utf8' }); assert.equal(out.status, 0, out.stderr); assert.equal(JSON.parse(out.stdout).status, 'prepared'); }
});
test('CLI rejects absolute paths and prints a stable bounded error object', () => {
  const out = spawnSync(process.execPath, [cli, 'team', 'route', path.join(root, 'examples/route-public.json')], { cwd: root, encoding: 'utf8' }); assert.equal(out.status, 1); assert.equal(JSON.parse(out.stderr).code, 'WORKBENCH_INPUT'); assert.equal(out.stdout, '');
});
test('demo prints a complete DAG lifecycle without runtime acceptance', () => {
  const out = spawnSync(process.execPath, [path.join(root, 'examples/demo.cjs')], { cwd: root, encoding: 'utf8' }); assert.equal(out.status, 0, out.stderr); assert.match(out.stdout, /"allCandidatesAccepted": true/); assert.match(out.stdout, /"runtimeAccepted": false/); assert.match(out.stdout, /accepted-candidate/);
});
test('public package code contains no private workspace paths or vendor model defaults', () => {
  const files = ['lib/validation.cjs', 'lib/lineup.cjs', 'lib/browser-features.cjs', 'lib/team-router.cjs', 'lib/team-state.cjs', 'lib/index.cjs', 'bin/workbench.cjs', 'examples/demo.cjs']; const text = files.map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n'); assert.doesNotMatch(text, /(?:[a-z]:[\\/](?:users|documents and settings)[\\/]|\/(?:home|users)\/[^/]+\/)|require\s*\([^)]*(?:private|memory)[\\/]|(?:model|provider)(?:id)?\s*:\s*['"][^'"]+['"]/i);
});
