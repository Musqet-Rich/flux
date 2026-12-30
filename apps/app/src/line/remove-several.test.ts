import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { keepAll, listen, hello, world } from '../../test/line-world.ts';
import type { World } from '../../test/line-world.ts';
import type { Person, ScriptedBox } from '../../test/scripted-box.ts';
import { add, person } from '../../test/scripted-box.ts';
import type { Line } from '../connection/seam.ts';
import { Home } from './home.ts';

// A removal with all that goes and stays with it, and when it is done (3-security, 3.3).

const time = 1_800_000_000_000;

beforeEach(() => {
  vi.useFakeTimers({ now: time, toFake: ['Date'] });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const answersAll = (box: ScriptedBox): void => {
  box.heard = (message, end) => {
    if (message.type !== 'req') return;
    const error = { code: 'not_found', text: 'there is no such pairing' };
    void end.say({ type: 'res', id: message.id, ok: false, error });
  };
};
const recordsOf = ({ calls }: ScriptedBox): string[] =>
  calls.all.flatMap(({ got }) =>
    got.all.flatMap((said) => (said.type === 'members' ? said.records : [])),
  );

// The app is connected to `first`, which knows two more boxes and a phone that came in through
// `lost`.
const lostBox = async (): Promise<
  World & { first: ScriptedBox; lost: ScriptedBox; third: ScriptedBox; guest: Person; line: Line }
> => {
  const made = await world(3);
  const [first, lost, third] = made.boxes as [ScriptedBox, ScriptedBox, ScriptedBox];
  const guest = await person();
  await made.home.take([add(guest, 'app', lost)], first.id);
  const { line } = await made.open();
  expect(line.box()).toBe(first.id);
  return { ...made, first, lost, third, guest, line };
};
const isKnown = ({ home }: World): boolean[] => home.removals.now().map((one) => one.isKnown);
const idsIn = ({ home }: World): string[] => home.members.now().map(({ id }) => id);

test('what is not ticked stays, and is added anew if it came in only through the removed one', async () => {
  const made = await lostBox();
  const { home, first, lost, third, guest, app, line } = made;
  const later = time + 1;
  vi.setSystemTime(later);
  home.remove({ members: [lost.id], keep: [guest.id, app.id, first.id, third.id] });
  expect(idsIn(made)).not.toContain(lost.id);
  await vi.waitFor(() => {
    const told = recordsOf(first).map((text) => JSON.parse(text) as Record<string, unknown>);
    expect(told).toContainEqual({ kind: 'remove', id: lost.id, time: later });
    expect(told).toContainEqual(
      expect.objectContaining({ kind: 'add', id: guest.id, through: first.id, time: later }),
    );
    // The third did not come in through it, so nothing is written of it.
    expect(told).not.toContainEqual(
      expect.objectContaining({ kind: 'add', id: third.id, time: later }),
    );
  });
  expect(home.questions.now()).toEqual([]);
  line.close();
});

test('what is ticked is removed in the same step', async () => {
  const made = await lostBox();
  const { home, lost, guest, line } = made;
  home.remove({ members: [lost.id, guest.id], keep: [] });
  expect(idsIn(made)).not.toContain(guest.id);
  expect(home.removals.now().map(({ member }) => member.id)).toEqual([lost.id, guest.id]);
  line.close();
});

test('it is done only once a box has answered something that was asked after it', async () => {
  const made = await lostBox();
  const { home, first, lost, line } = made;
  home.remove({ members: [lost.id], keep: [] });
  await vi.waitFor(() => {
    expect(first.end.got.all.filter(({ type }) => type === 'req')).toHaveLength(1);
  });
  expect(isKnown(made)).toEqual([false]);
  line.close();
  // The next line, and this one answers.
  answersAll(first);
  const heard = listen();
  const again = made.seam.open(heard);
  again.send(hello);
  await vi.waitFor(() => {
    expect(isKnown(made)).toEqual([true]);
  });
  // The app above did not ask for it, and hears nothing of it.
  expect(heard.frames.all.filter(({ type }) => type === 'res')).toEqual([]);
  // A box is greeted before it is asked anything, or it would end the line.
  const said = first.end.got.all.map(({ type }) => type).filter((type) => type !== 'members');
  expect(said.slice(0, 2)).toEqual(['hello', 'req']);
  again.close();
});

test('the removed box itself does not make it done, but another that tells of it does', async () => {
  const made = await lostBox();
  const { home, first, lost, shelf, line } = made;
  home.remove({ members: [lost.id], keep: [] });
  line.close();
  const gone = JSON.stringify({ kind: 'remove', id: lost.id, time });
  await home.take([gone], lost.id);
  expect(isKnown(made)).toEqual([false]);
  await home.take([gone], first.id);
  expect(isKnown(made)).toEqual([true]);
  // Also when the page is opened again.
  await vi.waitFor(async () => {
    const later = await Home.open(shelf);
    expect(later?.removals.now().map((one) => one.isKnown)).toEqual([true]);
  });
});

test('the box in reach is removed through the next one', async () => {
  const made = await lostBox();
  const { home, first, lost } = made;
  keepAll(home, [lost]);
  answersAll(lost);
  home.remove({ members: [first.id], keep: [] });
  const { line } = await made.open();
  expect(line.box()).not.toBe(first.id);
  line.close();
});
