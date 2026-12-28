// By hand, with a real Claude Code, before a release and when a new one comes out:
//   node test/contract/claude.ts <the program>          does it still do what Flux relies on?
//   node test/contract/claude.ts <the program> record   and write what it said as the fixtures
// It has a made-up sign-in, a server of its own and a temporary home: nothing real is touched.
// When all is well, the version belongs in tested-versions.ts.
import { chmodSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

import { claudeAgent } from '../../src/agent/claude/claude-agent.ts';
import { keepRecording } from './keep-recording.ts';
import { pretendServer } from './pretend-server.ts';
import { runScenario } from './run-scenario.ts';
import { scenarios } from './scenarios.ts';

const [, , program = 'claude', mode] = process.argv;
const tap = join(import.meta.dirname, 'tap.ts');
chmodSync(tap, 0o755);

const tryOne = async (scenario: (typeof scenarios)[number]): Promise<boolean> => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'flux-contract-')));
  const giveUp = delay(20_000, undefined, { ref: false });
  const server = await pretendServer(scenario.answerTo);
  try {
    const recording = join(folder, 'tap.jsonl');
    const env = { TAP_PROGRAM: program, TAP_FILE: recording };
    const seen = await runScenario(scenario, {
      program: tap,
      folder,
      server: server.address,
      recording,
      env,
      giveUp,
    });
    const { expected, name, read } = scenario;
    const good = isDeepStrictEqual(seen, {
      events: expected,
      read,
      doubtful: false,
      logged: [],
      gaps: [],
    });
    console.log(good ? 'good ' : 'WRONG', name, good ? '' : JSON.stringify(seen, undefined, 2));
    if (good && mode === 'record') await keepRecording(name, folder);
    return good;
  } finally {
    server.close();
    rmSync(folder, { recursive: true, force: true });
  }
};

const privateFolder = realpathSync(mkdtempSync(join(tmpdir(), 'flux-contract-')));
const agent = claudeAgent({
  program,
  boxKey: Buffer.from('made up'),
  privateFolder,
  log: console.log,
});
const check = await agent.check({ PATH: process.env['PATH'] ?? '' });
console.log(JSON.stringify(check));
rmSync(privateFolder, { recursive: true, force: true });
const all = await Promise.all(scenarios.map((scenario) => tryOne(scenario)));
process.exitCode = check.usable && !all.includes(false) ? 0 : 1;
