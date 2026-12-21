import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { nudgeHarness } from '../test/nudge-harness.ts';
import { piHarness } from '../test/pi-harness.ts';
import { sessionHarness } from '../test/session-harness.ts';

// Turn provenance (ADR 0042 § 4) through the real supervisor and adapters, the fake agents
// replaying real captures: every case so far, each turn logging exactly one `turn.started`, before
// its `turn.ended`, with the sources it is for.

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

const turnRows = (emitted: FluxEvent[]): string[] =>
  emitted.flatMap((e) =>
    e.parent === undefined && (e.type === 'turn.started' || e.type === 'turn.ended')
      ? [e.type]
      : [],
  );

const started = (emitted: FluxEvent[]): string[][] =>
  emitted.flatMap((e) =>
    fluxEvent.isKnown(e) && e.type === 'turn.started' ? [e.payload.provenance ?? []] : [],
  );

const ends = (emitted: FluxEvent[]): number =>
  emitted.filter((e) => e.type === 'turn.ended' && e.parent === undefined).length;

interface Run {
  emitted: FluxEvent[];
  close: () => Promise<void>;
}

const m1 = { manager: 'm1' };

// A nudge sequence: the held writes go after the notes turn and the daemon's own compaction.
const nudged = async (senders: ('operator' | typeof m1)[]): Promise<Run> => {
  const h = await nudgeHarness('compact-manual');
  await h.supervisor.send('Reply with the single word ok.', [], [], null, [], 'operator');
  await until(() => h.supervisor.state() === 'idle');
  // In order, each held as it arrives.
  await senders.reduce<Promise<unknown>>(
    (prior, from, i) => prior.then(() => h.supervisor.send(`write ${i}`, [], [], null, [], from)),
    Promise.resolve(),
  );
  await until(() => ends(h.emitted) === 4);
  return { emitted: h.emitted, close: () => h.supervisor.close() };
};

const scenarios: [string, () => Promise<Run>, string[][]][] = [
  [
    'a write folded into the running turn',
    async () => {
      const h = await sessionHarness({ FLUX_FAKE_HANG_PREFIX: 'go' });
      await h.supervisor.send('go', [], [], null, [], 'operator');
      await h.supervisor.send('also', [], [], null, [], m1);
      await until(() => ends(h.emitted) === 1);
      return { emitted: h.emitted, close: () => h.supervisor.close() };
    },
    [['operator']],
  ],
  [
    'a write sent during a turn that Claude runs as its own turn after it',
    async () => {
      const h = await sessionHarness({ FLUX_FAKE_QUEUE_PREFIX: 'queued:' });
      await h.supervisor.send('go', [], [], null, [], 'operator');
      await h.supervisor.send('queued: A', [], [], null, [], m1);
      await until(() => ends(h.emitted) === 1);
      await h.supervisor.send('B', [], [], null, [], 'operator');
      await until(() => ends(h.emitted) === 3);
      return { emitted: h.emitted, close: () => h.supervisor.close() };
    },
    [['operator'], ['manager:m1', 'operator'], ['operator']],
  ],
  [
    'a pi follow-up that comes as a run of its own',
    async () => {
      const h = await piHarness(['text-reply', 'text-reply']);
      await h.supervisor.send('hi', [], [], null, [], 'operator');
      await h.supervisor.send('and then', [], [], null, [], m1);
      await until(() => ends(h.emitted) === 2);
      await until(() => h.supervisor.state() === 'idle');
      return { emitted: h.emitted, close: () => h.supervisor.close() };
    },
    [['operator'], ['manager:m1']],
  ],
  [
    'a nudge sequence, its turns sent while the session stays running',
    () => nudged(['operator']),
    [['operator'], ['self'], ['self'], ['operator']],
  ],
  [
    'a held batch carrying every sender',
    () => nudged([m1, 'operator']),
    [['operator'], ['self'], ['self'], ['manager:m1', 'operator']],
  ],
];

test.each(scenarios)('%s: one turn.started per turn, with its sources', async (_, run, rows) => {
  const { emitted, close } = await run();
  await close();
  expect(started(emitted)).toEqual(rows);
  expect(turnRows(emitted)).toEqual(rows.flatMap(() => ['turn.started', 'turn.ended']));
});
