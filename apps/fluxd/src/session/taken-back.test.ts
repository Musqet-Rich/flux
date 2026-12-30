// @full-writes
import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { payingBox, waits } from '../../test/paying-box.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { watchedAgent } from '../../test/watched-agent.ts';
import type { Script } from '../agent/script.ts';

const { subscription, api, key, address, managed, and, answer, pick, idOf } = signIns;
const WORK = '00000000-0000-4000-8000-000000000001';

// Its first turn leaves something running, whose end opens a turn of the agent's own.
const leaving = (until: Promise<void>): Script =>
  byText({
    one: [{ do: 'background', id: WORK, until, reply: [{ do: 'say', text: 'My own turn.' }] }],
  });

// Until the agent was ended, and all that this comes to is written.
const dropped = async (box: RunningBox, session: string): Promise<void> => {
  await box.until(() => box.state(session)?.background === null);
  expect(box.bodies('note', session).at(-1)?.text).toContain(WORK);
};

test.each([
  ['a key', key],
  ['an address', address],
])('a yes to %s that is taken back ends the agent, though nothing waits', async (_, found) => {
  const over = Promise.withResolvers<void>();
  const { box, running, starts } = await payingBox(and(found), leaving(over.promise));
  const { session } = box.open('one');
  await waits(box, session, 'sign_in');
  const asked = answer(box, session, 'use');
  box.sessions.look();
  await box.turns(session, 1);
  box.sessions.look();
  expect(running()).toBe(1);
  answer(box, session, 'picked', asked);
  box.sessions.look();
  await dropped(box, session);
  expect(running()).toBe(0);
  over.resolve();
  box.send(session, 'two');
  await box.turns(session, 2);
  expect(starts.map(({ agreed }) => agreed)[1]).toEqual({ beside: [] });
  expect(box.bodies('turn.ended', session)[1]?.account).toBe(idOf(subscription));
  expect(box.bodies('msg.agent', session)).toEqual([]);
});

test.each([
  ['another account', 'org/other/subscription'],
  ['none', null],
])('one that costs money for each turn is left at once when %s is picked', async (_, next) => {
  const { box, running } = await payingBox(api, leaving(new Promise(() => {})));
  pick(box, idOf(api));
  const { session } = box.open('one');
  await box.turns(session, 1);
  box.sessions.look();
  expect(running()).toBe(1);
  pick(box, next);
  box.sessions.look();
  await dropped(box, session);
  expect(running()).toBe(0);
});

test('nobody knows the account under managed settings, so no pick ends that agent', async () => {
  const hidden = { pays: 'unknown', others: [managed] } as const;
  const { box, running } = await payingBox(hidden, leaving(new Promise(() => {})));
  const { session } = box.open('one');
  await waits(box, session, 'sign_in');
  answer(box, session, 'use');
  pick(box, 'org/other/subscription');
  box.sessions.look();
  await box.turns(session, 1);
  box.sessions.look();
  expect(running()).toBe(1);
  expect(box.state(session)?.background).toHaveLength(1);
});

test('a subscription goes on when no account is picked any more', async () => {
  const { box, running } = await payingBox(subscription);
  pick(box, idOf(subscription));
  const { session } = box.open('one');
  await box.turns(session, 1);
  pick(box, null);
  box.sessions.look();
  expect(running()).toBe(1);
});

test('a yes that is taken back during a turn counts when it ends', async () => {
  const go = Promise.withResolvers<void>();
  const { box, running } = await payingBox(
    and(key),
    byText({
      one: [
        { do: 'background', id: WORK, until: new Promise(() => {}), reply: [] },
        { do: 'wait', until: go.promise },
      ],
    }),
  );
  const { session } = box.open('one');
  await waits(box, session, 'sign_in');
  const asked = answer(box, session, 'use');
  box.sessions.look();
  await box.until(() => box.state(session)?.background?.length === 1);
  answer(box, session, 'picked', asked);
  box.sessions.look();
  expect(running()).toBe(1);
  // Nobody looks after this.
  go.resolve();
  await dropped(box, session);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'finished' }]);
  expect(running()).toBe(0);
});

test('a message that the agent still holds goes back when its account is left', async () => {
  const hand = handAgent();
  const nothing = { read: new Set<string>(), doubtful: false };
  const box = await runningBox({ ...hand.agent, history: () => Promise.resolve(nothing) });
  const { session, id } = box.open('one');
  await hand.gave(1);
  // The turn ended before it was read.
  hand.tell({ kind: 'turn-opened', by: 'agent' }, ended([]));
  pick(box, 'org/other/subscription');
  box.sessions.look();
  await waits(box, session, 'other_account');
  expect(box.queue(session)).toMatchObject([{ id }]);
  expect(hand.given).toHaveLength(1);
});

test('the agent is ended also if what was lost cannot be written at first', async () => {
  const disk = fullDisk((kinds) => kinds.includes('note'));
  const inner = await payingBox(api, leaving(new Promise(() => {})));
  const { watched, running } = watchedAgent(inner.watched);
  const box = await runningBox(watched, { around: disk.around });
  pick(box, idOf(api));
  const { session } = box.open('one');
  await box.turns(session, 1);
  pick(box, 'org/other/subscription');
  box.sessions.look();
  expect(running()).toBe(0);
  expect(box.troubles).toHaveLength(1);
  disk.full = false;
  box.sessions.look();
  await dropped(box, session);
});
