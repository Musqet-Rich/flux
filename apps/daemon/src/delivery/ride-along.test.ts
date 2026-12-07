import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { NudgeHarness } from '../../test/nudge-harness.ts';
import { nudgeHarness, nudgeSettings } from '../../test/nudge-harness.ts';
import { createInboxStore } from '../routing/create-inbox-store.ts';
import type { Delivery } from './create-delivery.ts';
import { createDelivery } from './create-delivery.ts';

// Delivery through the real supervisor, Claude adapter and nudge sequence, the fake agent
// replaying a capture (ADR 0042 § 7): queued entries riding along with the operator's write, and
// a wake held behind a nudge sequence, whose turn still lists the wake text in `writes`.

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

const settled = (h: NudgeHarness, turns: number): boolean =>
  ends(h) === turns && h.supervisor.state() === 'idle';

// The first `msg.user` after the first turn: the wake text.
const wakeText = (events: readonly FluxEvent[]) =>
  events.find((e) => e.type === 'msg.user' && e.seq > 3);

const ends = (h: NudgeHarness): number =>
  h.emitted.filter((e) => e.type === 'turn.ended' && e.parent === undefined).length;

interface Wired {
  h: NudgeHarness;
  delivery: Delivery;
  inbox: ReturnType<typeof createInboxStore>;
  fire: () => void;
  // Replays what the supervisor emitted, so the binding sees the turn.
  replay: () => void;
}

const wired = async (chainGate: boolean): Promise<Wired> => {
  const h = await nudgeHarness('compact-manual');
  h.db.prepare('UPDATE sessions SET manager = 1, chain = 1').run();
  h.sessions.create({ ...h.sessions.get('s1'), session: 'c', parent: 's1', manager: false });
  const inbox = createInboxStore(h.db, () => new Date());
  const timers: (() => void)[] = [];
  const clock = { t: 0 };
  const delivery = createDelivery({
    ...h,
    inbox,
    now: () => clock.t,
    schedule: (run) => {
      timers.push(run);
      return { cancel: () => {} };
    },
    settings: { get: () => nudgeSettings, getRouting: () => true },
  });
  const emit = (event: FluxEvent): void => {
    delivery.observe(event);
  };
  delivery.connect({ emit, supervisor: () => h.supervisor, chainGate });
  const entry = { id: 'e1', manager: 's1', child: 'c', kind: 'done', waking: true, text: 'ok' };
  inbox.add(entry, (s) => {
    const payload = { target: 's1', entryId: s.id, kind: s.kind, waking: true };
    emit(h.log.append('c', { type: 'routed', payload }));
  });
  const fire = (): void => {
    clock.t += 5000;
    for (const run of timers.splice(0)) run();
  };
  const replay = (): void => {
    for (const event of h.emitted) emit(event);
  };
  return { h, delivery, inbox, fire, replay };
};

const operatorSend = (w: Wired, text: string): Promise<number> =>
  w.h.supervisor.send(text, [], [], null, [], 'operator', undefined, () =>
    w.delivery.rideAlong('s1'),
  );

const rows = (w: Wired) =>
  w.h.log
    .read('s1', 0)
    .events.slice(0, 4)
    .map((e) => [e.type, e.payload]);

test("queued entries ride along with the operator's write, in the operator's turn", async () => {
  const w = await wired(true);
  const seq = await operatorSend(w, 'Reply with the single word ok.');
  await until(() => settled(w.h, 1));
  const [wake] = w.h.log.read('s1', 0).events;
  expect(rows(w)).toEqual([
    ['wake', { entries: ['e1'], superseded: [], operator: true }],
    ['msg.user', { text: 'Reply with the single word ok.', from: 'operator' }],
    ['session.state', { state: 'running' }],
    ['turn.started', { provenance: ['operator', 'wake'], writes: [seq] }],
  ]);
  const [input] = w.h.sent();
  expect(input).toMatch(/^\[flux wake\] 1 entries[^]*\n\nReply with the single word ok\.$/u);
  w.replay();
  expect(w.inbox.entries('s1', ['delivered'])).toMatchObject([{ id: 'e1', wakeSeq: wake?.seq }]);
  await w.h.supervisor.close();
});

test('with the chain gate closed the operator write goes alone, as on main', async () => {
  const w = await wired(false);
  const seq = await operatorSend(w, 'Reply with the single word ok.');
  await until(() => ends(w.h) === 1);
  expect(rows(w).slice(0, 3)).toEqual([
    ['msg.user', { text: 'Reply with the single word ok.', from: 'operator' }],
    ['session.state', { state: 'running' }],
    ['turn.started', { provenance: ['operator'], writes: [seq] }],
  ]);
  expect(w.h.sent()).toEqual(['Reply with the single word ok.']);
  expect(w.inbox.entries('s1', ['queued'])).toMatchObject([{ id: 'e1' }]);
  await w.h.supervisor.close();
});

// G17: past the threshold the wake write is held, the session nudged and compacted, and the wake
// delivered in the held batch, whose `turn.started` lists it, so a device draws it as the box's.
test('a wake held behind a nudge sequence is listed by the turn that takes it', async () => {
  const w = await wired(true);
  await w.h.supervisor.send('Reply with the single word ok.', [], [], null, [], 'operator');
  await until(() => w.h.supervisor.state() === 'idle');
  w.fire();
  await until(() => ends(w.h) === 4);
  const events = w.h.log.read('s1', 0).events;
  const text = wakeText(events);
  expect(text?.payload).toMatchObject({ text: expect.stringMatching(/^\[flux wake\]/u) });
  const last = events.findLast((e) => e.type === 'turn.started');
  expect(last?.payload).toEqual({ provenance: ['wake'], writes: [text?.seq] });
  w.replay();
  expect(w.inbox.entries('s1', ['delivered'])).toMatchObject([{ id: 'e1' }]);
  await w.h.supervisor.close();
});

test('nothing rides along with a slash command, which must stay a command', async () => {
  const w = await wired(true);
  await operatorSend(w, '/compact');
  await until(() => settled(w.h, 1));
  expect(w.h.log.read('s1', 0).events[0]?.type).toBe('msg.user');
  expect(w.h.sent()).toEqual(['/compact']);
  expect(w.inbox.entries('s1', ['queued'])).toMatchObject([{ id: 'e1' }]);
  await w.h.supervisor.close();
});
