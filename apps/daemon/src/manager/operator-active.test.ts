import { expect, test } from 'vitest';

import { managerAsksHarness } from '../../test/manager-asks-harness.ts';
import { createHoldStore } from '../hold/create-hold-store.ts';
import type { Holds } from '../hold/create-holds.ts';
import { createHolds } from '../hold/create-holds.ts';
import type { Draft } from '../routing/route-drafts.ts';
import { createRoutingMarks } from '../routing/create-routing-marks.ts';

// A manager's verbs under an operator hold (ADR 0042 § 5), through the real control handler: send,
// close and answer are refused with `operator_active` for any manager, a plain one included; a
// read is not; the list shows the hold; its end notes the `chain` managers refused during it.
// On top of the harness's plain managers: `fm` > `gen` > `cap`.

const row = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };
const chain = { manager: true, chain: true };

const setup = () => {
  const ended: Draft[][] = [];
  const made: { holds: Holds | null } = { holds: null };
  const h = managerAsksHarness({
    operatorHolds: (db, sessions) => {
      const holds = createHolds({
        store: createHoldStore(db),
        sessions,
        marks: createRoutingMarks(db),
        settings: { getRouting: () => true },
        ended: (_session, notes) => {
          ended.push(notes);
        },
      });
      holds.connect({ push: () => Promise.resolve(), chainGate: true });
      made.holds = holds;
      return holds;
    },
  });
  const add = (session: string, extra: object): void => {
    h.sessions.create({ ...row, session, worktree: `/w/${session}`, ...extra });
  };
  add('fm', chain);
  add('gen', { ...chain, parent: 'fm', opener: 'fm' });
  add('cap', { parent: 'gen', opener: 'gen' });
  return { h, ended, holds: made.holds as unknown as Holds };
};

test('while the operator holds a captain, every manager is refused but may still read', async () => {
  const { h, holds, ended } = setup();
  const { seq } = h.log.append('cap', { type: 'msg.user', payload: { text: 'mine now' } });
  holds.sent('cap', 'mine now', seq, () => false);
  const active = /^operator_active: the operator is working with session cap/u;
  await expect(
    h.handle({ type: 'session.send', session: 'gen', target: 'cap', text: 'go' }),
  ).rejects.toThrow(active);
  await expect(
    h.handle({ type: 'session.update', session: 'fm', target: 'cap', archive: true }),
  ).rejects.toThrow(active);
  await expect(
    h.handle({ type: 'session.answer', session: 'gen', target: 'cap', askId: 'a', answer: 'y' }),
  ).rejects.toThrow(active);
  await expect(
    h.handle({ type: 'session.send', session: 'mgr', target: 'cap', text: 'go' }),
  ).rejects.toThrow(active);
  // Broadcast sends each copy through the single send, so its copy to `cap` is refused too.
  const cast = await h.handle({
    type: 'session.broadcast',
    session: 'gen',
    targets: ['cap'],
    text: 'go',
  });
  expect(JSON.stringify(cast)).toContain('operator_active');
  await expect(h.handle({ type: 'session.read', session: 'gen', target: 'cap' })).resolves.toEqual(
    expect.objectContaining({ count: 1 }),
  );
  const list = (await h.handle({ type: 'sessions.list', session: 'gen' })) as {
    sessions: object[];
  };
  expect(list.sessions).toEqual([expect.objectContaining({ session: 'cap', held: 'send' })]);
  expect(h.sends).toEqual([]);
  holds.release('cap');
  expect(ended.map((notes) => notes.map((n) => n.manager))).toEqual([['gen', 'fm']]);
  await h.handle({ type: 'session.send', session: 'gen', target: 'cap', text: 'go' });
  expect(h.sends).toEqual(['cap: go']);
});
