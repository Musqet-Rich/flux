// By hand, with a real Claude Code, before a release and when a new one comes out:
//   node test/contract/claude.ts <the program>          does it still do what Flux relies on?
//   node test/contract/claude.ts <the program> record   and write what it said as the fixtures
// It has a made-up sign-in, a server of its own and a temporary home: nothing real is touched.
// When all is well, the version belongs in tested-versions.ts.
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { claudeAgent } from '../../src/agent/claude/claude-agent.ts';
import { box, runScenario } from './run-scenario.ts';
import { scenarios } from './scenarios.ts';
import { sessionStory } from './session-story.ts';
import { tryWithClaude } from './try-with-claude.ts';

const [, , program = 'claude', mode] = process.argv;
const trials = scenarios.map((scenario) => ({
  name: scenario.name,
  answerTo: scenario.answerTo,
  run: (place: Parameters<typeof runScenario>[1]) => runScenario(scenario, place),
  expected: {
    events: scenario.expected,
    read: scenario.read,
    doubtful: false,
    logged: [],
    gaps: [],
  },
}));

const privateFolder = realpathSync(mkdtempSync(join(tmpdir(), 'flux-contract-')));
const agent = claudeAgent({
  program,
  box,
  privateFolder,
  log: console.log,
});
const check = await agent.check({ PATH: process.env['PATH'] ?? '' });
console.log(JSON.stringify(check));
rmSync(privateFolder, { recursive: true, force: true });
const how = { program, keep: mode === 'record' };
const all = await Promise.all([...trials, sessionStory].map((trial) => tryWithClaude(trial, how)));
process.exitCode = check.usable && !all.includes(false) ? 0 : 1;
