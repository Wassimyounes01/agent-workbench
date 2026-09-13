#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const api = require('../lib/index.cjs');
const { fields } = require('../lib/validation.cjs');

function fail(message) { const error = new Error(message); error.code = 'WORKBENCH_INPUT'; throw error; }
function readInput(filename) {
  if (typeof filename !== 'string' || !filename || path.isAbsolute(filename)) fail('input path must be a relative file');
  const root = fs.realpathSync(process.cwd()), absolute = path.resolve(root, filename), relative = path.relative(root, absolute);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) fail('input path escapes current directory');
  const stat = fs.lstatSync(absolute); if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 131072) fail('input must be one bounded regular file');
  if (fs.realpathSync(absolute) !== absolute) fail('input path is not canonical');
  return JSON.parse(fs.readFileSync(absolute, 'utf8'));
}

function main(argv) {
  const usage = 'usage: agent-workbench team <list|route|plan|advance|validate|inspect|brief|replay> [input.json]';
  if (argv[0] !== 'team') fail(usage);
  const command = argv[1];
  if (command === 'list' && argv.length === 2) return api.listRoles();
  if (!['route', 'plan', 'advance', 'validate', 'inspect', 'brief', 'replay'].includes(command) || argv.length !== 3) fail(usage);
  const input = readInput(argv[2]);
  if (command === 'route') return api.routeTask(input);
  if (command === 'plan') return api.planTeam(input);
  if (command === 'validate') return api.validateTeam(input);
  if (command === 'replay') return api.replayTeam(input);
  if (command === 'inspect' || command === 'brief') {
    const required = new Set(command === 'brief' ? ['state', 'taskId'] : ['state']);
    const request = fields(input, 'input', new Set([...required, 'options']), required);
    if (command === 'inspect') return api.inspectTeam(request.get('state'), request.get('options'));
    return api.buildTaskBrief(request.get('state'), request.get('taskId'), request.get('options'));
  }
  return api.advanceTeam(input);
}

try { process.stdout.write(`${JSON.stringify(main(process.argv.slice(2)), null, 2)}\n`); }
catch (error) { process.stderr.write(`${JSON.stringify({ ok: false, code: error.code || 'WORKBENCH_INVALID', error: error.message })}\n`); process.exitCode = 1; }
