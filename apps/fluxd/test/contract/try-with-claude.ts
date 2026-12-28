import { chmodSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

import { keepRecording } from './keep-recording.ts';
import { type Answer, pretendServer, type Said } from './pretend-server.ts';
import type { RunScenario } from './run-scenario.ts';

export interface Trial {
  readonly name: string;
  readonly answerTo: (said: Said) => Answer;
  readonly run: (place: RunScenario) => Promise<unknown>;
  readonly expected: unknown;
}

const tap = join(import.meta.dirname, 'tap.ts');

// Runs this with the real program, in a folder of its own, and says whether it went as expected.
// Then what the program said becomes the fixture, if `keep`.
export const tryWithClaude = async (
  { name, answerTo, run, expected }: Trial,
  { program, keep }: { readonly program: string; readonly keep: boolean },
): Promise<boolean> => {
  chmodSync(tap, 0o755);
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'flux-contract-')));
  const giveUp = delay(20_000, undefined, { ref: false });
  const server = await pretendServer(answerTo);
  try {
    const recording = join(folder, 'tap.jsonl');
    const env = { TAP_PROGRAM: program, TAP_FILE: recording };
    const place = { program: tap, folder, server: server.address, recording, env, giveUp };
    const seen = await run(place);
    const good = isDeepStrictEqual(seen, expected);
    console.log(good ? 'good ' : 'WRONG', name, good ? '' : JSON.stringify(seen, undefined, 2));
    if (good && keep) await keepRecording(name, folder);
    return good;
  } finally {
    server.close();
    rmSync(folder, { recursive: true, force: true });
  }
};
