import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { tempFolder } from '../temp-folder.ts';
import { piScenarios } from './pi-scenarios.ts';
import { runPiScenario } from './run-pi-scenario.ts';

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// What was used comes from a model on the computer of the recording: every count, and no cost, as
// nobody gave Pi a price.
const counts = 'used model input output cacheRead cacheWrite5m';

test.each(piScenarios)('what Pi said is understood: $name', async (scenario) => {
  const { asksModel, expected: events, name, read } = scenario;
  const folder = await tempFolder();
  const env = {
    REPLAY_FILE: here(`../fixtures/pi/${name}.jsonl`),
    TAP_FILE: join(folder, 'tap.jsonl'),
  };
  const seen = await runPiScenario(scenario, { program: here('replay-pi.ts'), folder, env });
  const used = [counts].filter(() => asksModel);
  expect(seen).toEqual({ events, used, read, doubtful: false, logged: [] });
});
