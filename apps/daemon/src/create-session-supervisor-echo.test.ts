import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { sessionHarness } from '../test/session-harness.ts';

// A write folded into the running turn, through the real supervisor and Claude adapter, the fake
// agent replaying a real capture (fixtures/claude/queued-mid-turn): the turn stops until the
// second write comes, then plays its echo inside the turn, so the supervisor reads the session idle
// with nothing pending at the turn's end, with no settle window to wait out.

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

const first = 'Use the Bash tool to run `sleep 6`, then reply with the single word first.';
const second = 'Reply with the single word second.';

test("a write folded into the running turn is consumed by its echo, idle with nothing queued at the turn's end", async () => {
  const h = await sessionHarness({
    FLUX_FAKE_FIXTURE: fileURLToPath(
      new URL('../test/fixtures/claude/queued-mid-turn.jsonl', import.meta.url),
    ),
    FLUX_FAKE_FOLD_PREFIX: 'Reply',
  });
  await h.supervisor.send(first, [], [], null, [], 'operator');
  await until(() => h.supervisor.state() === 'running');
  await h.supervisor.send(second, [], [], null, [], 'operator');
  // Folded into the running turn, as far as anyone can tell yet: it may still run as a turn of its own.
  expect(h.supervisor.inFlight().turn.map((w) => w.source)).toEqual(['operator', 'operator']);
  await until(() => h.emitted.some((e) => e.type === 'turn.ended'));
  await until(() => h.supervisor.state() === 'idle');
  expect(h.supervisor.inFlight()).toEqual({ turn: [], queued: [] });
  expect(h.supervisor.unconsumed()).toBe(false);
  await h.supervisor.close();
});
