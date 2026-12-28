import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { tempFolder } from '../temp-folder.ts';
import { runScenario } from './run-scenario.ts';
import { scenarios } from './scenarios.ts';

const program = fileURLToPath(new URL('replay.ts', import.meta.url));
const recorded = (name: string): string =>
  fileURLToPath(new URL(`../fixtures/claude/${name}`, import.meta.url));

test.each(scenarios)('what Claude Code said is understood: $name', async (scenario) => {
  const { expected: events, name, read } = scenario;
  const folder = await tempFolder();
  const seen = await runScenario(scenario, {
    program,
    folder,
    server: 'http://127.0.0.1:9',
    recording: recorded(`${name}.jsonl`),
    env: { REPLAY_FILE: recorded(`${name}.jsonl`) },
  });
  expect(seen).toEqual({ events, read, doubtful: false, logged: [], gaps: [] });
});
