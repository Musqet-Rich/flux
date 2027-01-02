import type { MemberType } from '@flux/protocol';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { badRelay } from '../../test/bad-relay.ts';
import type { Person } from '../../test/people.ts';
import { added, person, removed } from '../../test/people.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import type { Box } from '../open-box.ts';
import { openBox } from '../open-box.ts';
import type { BoxesAwake } from './boxes-awake.ts';
import { boxesAwake } from './boxes-awake.ts';
import type { OtherBoxes } from './other-boxes.ts';
import { otherBoxes } from './other-boxes.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

interface World {
  box: Box;
  boxes: OtherBoxes;
  others: BoxesAwake;
  member: (type: MemberType) => Promise<Person>;
  // Ends all.
  close: () => void;
}

const world = async (now = (): number => 1000): Promise<World> => {
  const box = await openBox(await tempFolder(), now);
  const { url } = await badRelay();
  const others = boxesAwake();
  const boxes = otherBoxes({
    self: box.id,
    own: box.pair,
    members: box.members,
    others,
    now,
    relays: () => [url.origin],
    isDue: () => false,
    visit: () => ({
      joined: () => {},
      left: () => {},
      data: () => Promise.resolve(),
      over: () => {},
    }),
    serve: () => ({ frame: () => {}, gone: () => {} }),
  });
  const close = boxes.open();
  onTestFinished(() => {
    close();
    box.close();
  });
  const member = async (type: MemberType): Promise<Person> => {
    const who = await person();
    await box.members.add({ key: who.key, type, name: undefined });
    return who;
  };
  return { box, boxes, others, member, close };
};

test('a box that is alone, or has only apps and limited boxes, calls nobody and has no clock', async () => {
  const { member } = await world();
  await member('app');
  await member('limited');
  expect(vi.getTimerCount()).toBe(0);
});

test('a new full box is called, and one that is removed not any more', async () => {
  const { box, boxes, others, member, close } = await world();
  const { id } = await member('full');
  // The clock, and the pause before the call.
  expect(vi.getTimerCount()).toBe(2);
  const line = { isClosed: false };
  const answering = boxes.serve({
    id,
    type: 'full',
    by: 'them',
    silent: () => 0,
    send: () => {},
    close: () => {
      line.isClosed = true;
    },
  });
  answering.frame({ type: 'hello', version: '3', features: [], clock: 1 });
  expect(others.of(id)).toMatchObject({ awake: true });
  box.members.remove(id);
  // The front door ends its line, and tells it why.
  expect(line.isClosed).toBe(false);
  expect(others.of(id)).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
  await member('full');
  close();
  expect(vi.getTimerCount()).toBe(0);
});

test('after a sleep no line from before is trusted', async () => {
  let time = 1000;
  const { boxes, member } = await world(() => time);
  const { id } = await member('full');
  let closed = 0;
  const answering = boxes.serve({
    id,
    type: 'full',
    by: 'them',
    silent: () => 0,
    send: () => {},
    close: () => {
      closed += 1;
      answering.gone();
    },
  });
  // Busy.
  time += 15_000;
  vi.advanceTimersByTime(1000);
  expect(closed).toBe(0);
  time += 15_001;
  vi.advanceTimersByTime(1000);
  expect(closed).toBe(1);
  // It is to be called.
  expect(vi.getTimerCount()).toBe(2);
});

test('a box that may have been removed is not called until the operator has said so', async () => {
  const { box, member } = await world();
  const [one, other] = [await member('full'), await member('full')];
  const third = await person();
  await box.members.take([{ from: one.id, texts: [added(third, one)] }]);
  // Each of the two says that the other was removed.
  await box.members.take([
    { from: one.id, texts: [removed(other)] },
    { from: other.id, texts: [removed(one)] },
  ]);
  expect([one, other, third].map(({ id }) => box.members.standing(id))).toEqual([
    'dispute',
    'dispute',
    'served',
  ]);
  // The clock, and the pause before the call to the third.
  expect(vi.getTimerCount()).toBe(2);
  box.members.remove(one.id);
  expect(box.members.standing(third.id)).toBe('unanswered');
  expect(box.members.standing(other.id)).toBe('served');
  box.members.remove(other.id);
  expect(vi.getTimerCount()).toBe(0);
});

test('a box that was removed calls nobody', async () => {
  const { box, member } = await world();
  const other = await member('full');
  await box.members.take([{ from: other.id, texts: [removed({ id: box.id })] }]);
  expect(box.members.standing(other.id)).toBe('served');
  expect(vi.getTimerCount()).toBe(0);
});
