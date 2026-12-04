import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { nudgeHarness } from '../test/nudge-harness.ts';
import { piHarness } from '../test/pi-harness.ts';
import { sessionHarness } from '../test/session-harness.ts';

// Turn provenance (ADR 0042 § 4) where writes queue: a write Claude runs as its own turn after
// the one it was sent in, a pi `followUp` run that comes as a turn of its own, and a nudge sequence's turns, which the session
// runs without leaving `running`.

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

const started = (emitted: FluxEvent[]): string[][] =>
  emitted.flatMap((e) =>
    fluxEvent.isKnown(e) && e.type === 'turn.started' ? [e.payload.provenance ?? []] : [],
  );

const count = (emitted: FluxEvent[], type: string): number =>
  emitted.filter((e) => e.type === type).length;

test("a write Claude runs as its own turn after the one it was sent in is that turn's", async () => {
  const h = await sessionHarness({ FLUX_FAKE_QUEUE_PREFIX: 'queued:' });
  await h.supervisor.send('go', [], [], null, [], 'operator');
  // Sent while the first turn runs; Claude runs it as a turn of its own, later.
  await h.supervisor.send('queued: A', [], [], null, [], { manager: 'm1' });
  await until(() => count(h.emitted, 'turn.ended') === 1);
  // The turn ended, but A is still waiting for the turn it will start.
  expect(h.supervisor.unconsumed()).toBe(true);
  await h.supervisor.send('B', [], [], null, [], 'operator');
  await until(() => count(h.emitted, 'turn.ended') === 3);
  // A's turn starts with B written but waiting behind it, so it carries B's source too; B's own
  // turn is B's alone.
  expect(started(h.emitted)).toEqual([['operator'], ['manager:m1', 'operator'], ['operator']]);
  expect(h.supervisor.unconsumed()).toBe(false);
  await h.supervisor.close();
});

test('a write sent to pi mid-run joins the running turn, and the run pi starts for it carries it', async () => {
  const h = await piHarness(['text-reply', 'text-reply']);
  await h.supervisor.send('hi', [], [], null, [], 'operator');
  await h.supervisor.send('and then', [], [], null, [], { manager: 'm1' });
  expect(h.supervisor.provenance()).toEqual(['manager:m1', 'operator']);
  await until(() => count(h.emitted, 'turn.ended') === 2);
  await until(() => h.supervisor.state() === 'idle');
  expect(started(h.emitted)).toEqual([['operator'], ['manager:m1']]);
  expect(h.supervisor.unconsumed()).toBe(false);
  await h.supervisor.close();
});

test("a nudge sequence's turns each log who they are for, the held batch every sender", async () => {
  const h = await nudgeHarness('compact-manual');
  await h.supervisor.send('Reply with the single word ok.', [], [], null, [], 'operator');
  await until(() => h.supervisor.state() === 'idle');
  await h.supervisor.send('carry on', [], [], null, [], { manager: 'm1' });
  await h.supervisor.send('and this', [], [], null, [], 'operator');
  await until(() => count(h.emitted, 'turn.ended') === 4);
  // The first turn; the notes turn, from idle; the daemon's compaction and the held writes, sent
  // while the session stays running.
  expect(started(h.emitted)).toEqual([
    ['operator'],
    ['self'],
    ['self'],
    ['manager:m1', 'operator'],
  ]);
  await h.supervisor.close();
});
