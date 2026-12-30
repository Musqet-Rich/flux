import type { PretendFluxd } from '@flux/pretend-fluxd';
import { pretendFluxd } from '@flux/pretend-fluxd';
import type { SessionRow } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { Connection } from '../connection/connection.ts';
import type { InboxPlaces } from './inbox-places.ts';
import { inboxPlaces } from './inbox-places.ts';
import { openUnder } from './open-under.ts';

// Closing a team on the pretend fluxd, which refuses what the real one does.

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

interface Phone {
  connection: Connection;
  places: InboxPlaces;
  row: (title: string) => SessionRow;
  // The titles of the Lead and its Builders that are open.
  open: () => string[];
  said: () => string | undefined;
}

const phoneAt = (box: PretendFluxd): Phone => {
  const connection = new Connection(box, { version: '3.0.0' });
  const places = inboxPlaces(connection, { ahead: () => 0 });
  const rows = (): readonly SessionRow[] => connection.sessions.now().sessions;
  const row = (title: string): SessionRow => {
    const found = rows().find((one) => one.title === title);
    if (found === undefined) throw new Error(`there is no ${title}`);
    return found;
  };
  return {
    connection,
    places,
    row,
    open: () => {
      const lead = row('Docs refresh');
      return [...rows().filter((one) => one.reportsTo === lead.session), lead]
        .filter((one) => openUnder.isOpen(one))
        .map(({ title }) => title)
        .toSorted();
    },
    said: () => places.notices.now().at(-1)?.text,
  };
};
const pass = async (time = 200): Promise<void> => {
  await vi.advanceTimersByTimeAsync(time);
};
const start = async (): Promise<{ box: PretendFluxd; one: Phone; other: Phone }> => {
  const box = pretendFluxd({ delay: 5 });
  const phones = { box, one: phoneAt(box), other: phoneAt(box) };
  await pass();
  return phones;
};
const builders = ({ row }: Phone): Set<string> =>
  new Set([row('Take new pictures').session, row('Look for dead links').session]);
const all = ['Docs refresh', 'Look for dead links', 'Take new pictures'];

test('a Lead is settled with its Builders, and one undo brings all of them back', async () => {
  const { one } = await start();
  one.places.settle(one.row('Docs refresh'));
  await pass();
  // Nothing before it was answered.
  expect(one.open()).toEqual(all);
  one.places.closeTeam(builders(one));
  // The answer counts once.
  one.places.closeTeam(builders(one));
  await pass();
  expect(one.open()).toEqual([]);
  expect(one.places.asked.now()).toBeNull();
  expect(one.said()).toBe('Settled: “Docs refresh” and its 2 Builders.');
  one.places.notices.now().at(-1)?.undo?.();
  await pass();
  expect(one.open()).toEqual(all);
  expect(one.said()).toBe('Undone');
});

test('a Lead is deleted with its Builders, one of them on a box that is asleep, and all come back', async () => {
  const { one } = await start();
  expect(one.places.askTeam('delete', one.row('Docs refresh'))).toBe(true);
  one.places.closeTeam(builders(one));
  await pass();
  expect(all.map((title) => typeof one.row(title).deleted)).toEqual(['number', 'number', 'number']);
  one.places.notices.now().at(-1)?.undo?.();
  await pass();
  expect(one.open()).toEqual(all);
  expect(one.said()).toBe('Brought back');
});

test('a Builder that was not named is not closed unseen: it is asked again with that one', async () => {
  const { one } = await start();
  one.places.settle(one.row('Docs refresh'));
  one.places.closeTeam(new Set([one.row('Take new pictures').session]));
  await pass();
  expect(one.open()).toEqual(['Docs refresh', 'Look for dead links']);
  expect(one.places.asked.now()).toMatchObject({
    how: 'settle',
    said: 'Settled: “Take new pictures”. Its team has changed since you were asked.',
  });
  one.places.closeTeam(builders(one));
  await pass();
  expect(one.open()).toEqual([]);
  // One undo for both presses.
  one.places.notices.now().at(-1)?.undo?.();
  await pass();
  expect(one.open()).toEqual(all);
});

test('left after a part was done, that part can be undone', async () => {
  const { one } = await start();
  one.places.settle(one.row('Docs refresh'));
  one.places.closeTeam(new Set([one.row('Take new pictures').session]));
  await pass();
  one.places.leaveTeam();
  expect(one.said()).toBe('Settled: “Take new pictures”.');
  one.places.notices.now().at(-1)?.undo?.();
  await pass();
  expect(one.open()).toEqual(all);
});

test('two phones that close the same team at once leave it closed, and neither calls it a failure', async () => {
  const { one, other } = await start();
  for (const { places, row } of [one, other]) places.settle(row('Docs refresh'));
  for (const phone of [one, other]) phone.places.closeTeam(builders(phone));
  await pass();
  expect(one.open()).toEqual([]);
  expect(other.open()).toEqual([]);
  expect([one, other].map(({ places }) => places.asked.now())).toEqual([null, null]);
  expect(one.said()).toBe('Settled: “Docs refresh” and its 2 Builders.');
});

test('a Lead without open Builders is not asked about', async () => {
  const { one } = await start();
  for (const title of ['Take new pictures', 'Look for dead links'])
    one.places.settle(one.row(title));
  await pass();
  one.places.settle(one.row('Docs refresh'));
  expect(one.places.asked.now()).toBeNull();
  await pass();
  expect(one.open()).toEqual([]);
});
