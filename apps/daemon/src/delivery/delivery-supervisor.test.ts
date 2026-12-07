import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { SessionHarness } from '../../test/session-harness.ts';
import { nudgeSettings } from '../../test/nudge-harness.ts';
import { sessionHarness } from '../../test/session-harness.ts';
import { createInboxStore } from '../routing/create-inbox-store.ts';
import { createDelivery } from './create-delivery.ts';

// A wake through the real supervisor and Claude adapter, the fake agent replaying a capture: the
// log reads wake, its text's `msg.user`, `running`, then the wake turn's `turn.started` listing
// that `msg.user` in `writes`, which the PWA folds into one "Woke for N" row (ADR 0042 § 7).

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

const runAll = (runs: readonly (() => void)[]): void => {
  for (const run of runs) run();
};

const replay = (events: readonly FluxEvent[], emit: (event: FluxEvent) => void): void => {
  for (const event of events) emit(event);
};

const turnOver = (h: SessionHarness): boolean =>
  h.supervisor.state() === 'idle' && h.emitted.some((e) => e.type === 'turn.ended');

test('a wake is logged in order and bound to the turn it starts', async () => {
  const h = await sessionHarness();
  h.db.prepare('UPDATE sessions SET manager = 1, chain = 1').run();
  const child = { ...h.sessions.get('s1'), session: 'c', parent: 's1', chain: false };
  h.sessions.create({ ...child, manager: false });
  const inbox = createInboxStore(h.db, () => new Date());
  const timers: (() => void)[] = [];
  const schedule = (run: () => void) => {
    timers.push(run);
    return { cancel: () => {} };
  };
  const clock = { t: 0 };
  const now = (): number => clock.t;
  const delivery = createDelivery({
    ...h,
    inbox,
    schedule,
    now,
    settings: { get: () => nudgeSettings, getRouting: () => true },
  });
  const emit = (event: FluxEvent): void => {
    delivery.observe(event);
  };
  delivery.connect({ emit, supervisor: () => h.supervisor, chainGate: true });
  const entry = { id: 'e1', manager: 's1', child: 'c', kind: 'done', waking: true, text: 'ok' };
  inbox.add(entry, (s) => {
    emit(
      h.log.append('c', {
        type: 'routed',
        payload: { target: 's1', entryId: s.id, kind: s.kind, waking: true },
      }),
    );
  });
  clock.t = 5000;
  runAll(timers.splice(0));
  await until(() => turnOver(h));
  const rows = h.log.read('s1', 0).events.slice(0, 4);
  expect(rows.map((e) => e.type)).toEqual(['wake', 'msg.user', 'session.state', 'turn.started']);
  expect(rows[3]?.payload).toEqual({ provenance: ['wake'], writes: [rows[1]?.seq] });
  expect(rows[1]?.payload).toMatchObject({
    text: expect.stringMatching(/^\[flux wake\] 1 entries/u),
  });
  replay(h.emitted, emit);
  expect(inbox.entries('s1', ['delivered'])).toMatchObject([{ id: 'e1', wakeSeq: rows[0]?.seq }]);
  await h.supervisor.close();
});

// The wake text is then never folded into the operator's turn without `wake` among its sources.
test('a wake is refused when another write reached the session while it was prepared', async () => {
  const h = await sessionHarness();
  const operator = h.supervisor.send('hi', [], [], null, [], 'operator');
  const wake = h.supervisor.send('[flux wake] 1 entries', [], [], null, [], 'wake');
  await expect(wake).rejects.toMatchObject({ code: 'conflict' });
  await operator;
  const users = h.log.read('s1', 0).events.filter((e) => e.type === 'msg.user');
  expect(users.map((e) => e.payload)).toEqual([{ text: 'hi', from: 'operator' }]);
  await h.supervisor.close();
});
