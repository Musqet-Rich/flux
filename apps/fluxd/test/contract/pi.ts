// By hand, with a real Pi, before a release and when a new one comes out:
//   node test/contract/pi.ts <the program>          does it still do what Flux relies on?
//   node test/contract/pi.ts <the program> record   and write what it said as the fixtures
// A third word is the name of the only scenario to run. It needs macOS, and the Ollama of this computer
// with the model of the scenarios. Nothing else can be reached: see tap-pi.ts. All it reads is in a
// temporary folder. When all is well, the version belongs in tested-versions.ts.
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

import { keepPiRecording } from './keep-pi-recording.ts';
import type { PiScenario } from './pi-scenario.ts';
import { piScenarios } from './pi-scenarios.ts';
import { runPiScenario } from './run-pi-scenario.ts';

const [, , program = 'pi', mode, only] = process.argv;
const tap = fileURLToPath(new URL('tap-pi.ts', import.meta.url));

const attempt = async (scenario: PiScenario): Promise<boolean> => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'flux-contract-')));
  const { name, expected, read } = scenario;
  try {
    const seen = await runPiScenario(scenario, {
      program: tap,
      folder,
      env: { TAP_PROGRAM: program, TAP_FILE: join(folder, 'tap.jsonl') },
      giveUp: delay(60_000, undefined, { ref: false }),
    });
    const wanted = { events: expected, read, doubtful: false, logged: [] };
    const good = isDeepStrictEqual({ ...seen, used: undefined }, { ...wanted, used: undefined });
    console.log(good ? 'good ' : 'WRONG', name, JSON.stringify(seen, undefined, 2));
    if (good && mode === 'record') await keepPiRecording(name, folder);
    return good;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

const inOrder = async ([first, ...rest]: readonly PiScenario[]): Promise<boolean> => {
  if (!first) return true;
  const good = await attempt(first);
  return (await inOrder(rest)) && good;
};

const chosen = piScenarios.filter(({ name }) => only === undefined || name === only);
const quiet = chosen.filter(({ asksModel }) => !asksModel).map((one) => attempt(one));
const all = await Promise.all([...quiet, inOrder(chosen.filter(({ asksModel }) => asksModel))]);
process.exitCode = all.includes(false) ? 1 : 0;
