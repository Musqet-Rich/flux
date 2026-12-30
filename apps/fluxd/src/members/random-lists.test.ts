// @full-writes
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { plainList } from '../../test/plain-list.ts';
import { randomLetters } from '../../test/random-letters.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { members } from './members.ts';
import { membersFile } from './members-file.ts';
import { readRecords } from './read-records.ts';
import type { MemberList } from './standings.ts';
import { weigh } from './weigh.ts';

// Members that add, remove and accuse each other at random, judged by the program and by the plain
// form of the rule.

const { box, others, start } = randomLetters(0);
const read = async (...texts: readonly string[]) => {
  const brought = await readRecords.brought([{ from: box.id, texts }]);
  return brought.flatMap(({ records }) => records);
};
const first = plainList.first(await read(...start));

const { told } = plainList;
const membersOf = (list: MemberList): string[] => plainList.members(box.id, list);

const seeds = Array.from({ length: 300 }, (_, at) => at);

test('any messages in any order give the members that the plain rule gives', async () => {
  const seen = new Set<unknown>();
  const check = async (seed: number): Promise<void> => {
    const dice = randomLetters(seed);
    const brought = await readRecords.brought(dice.letters(6));
    const orders = [brought, brought.toReversed(), dice.shuffled(brought), dice.shuffled(brought)];
    for (const order of orders) {
      let list = first;
      let rest = order;
      // One, or some that came during one wait.
      while (rest.length > 0) {
        const some = rest.slice(0, 1 + dice.below(3));
        rest = rest.slice(some.length);
        expect(weigh(box.id, list, some)).toEqual(plainList.weigh(box.id, list, some));
        list = plainList.take(box.id, list, some);
      }
      for (const line of membersOf(list)) seen.add(line.split(' ')[2]);
    }
    // All during one wait: then the order is nothing.
    const lists = orders.map((order) => membersOf(plainList.take(box.id, first, order)));
    expect(new Set(lists.map((list) => list.join('\n'))).size).toBe(1);
  };
  await Promise.all(seeds.map((seed) => check(seed)));
  // Or it would show nothing.
  expect(seen).toEqual(new Set(['dispute', 'removed', 'served', 'unanswered']));
}, 30_000);

test.each([1, 2, 3, 4, 5, 6])(
  'so does the list on the disk, opened again and again: run %i',
  async (seed) => {
    const dice = randomLetters(seed);
    const path = join(await tempFolder(), 'members.db');
    const [own = '', ...rest] = start;
    const file = membersFile(path);
    file.begin(box.id, { text: own, heard: 1 });
    const records = rest.map((text) => ({ text, heard: 1 }));
    file.write({ records, claims: [], settled: [] });
    file.close();
    const open = () => members(membersFile(path), box.id, path, () => 1);
    let store = await open();
    let plain = first;
    const steps = {
      take: async () => {
        const letters = dice.letters(1 + dice.below(3));
        await store.take(letters);
        plain = plainList.take(box.id, plain, await readRecords.brought(letters));
      },
      settle: async () => {
        const { id } = dice.pick(others);
        store.remove(id);
        plain = plainList.remove(plain, await read(JSON.stringify({ kind: 'remove', id })), id);
      },
      open: async () => {
        store.close();
        store = await open();
      },
    };
    for (const step of Array.from({ length: 12 }, () =>
      dice.pick(['take', 'take', 'take', 'settle', 'open'] as const),
    )) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      await steps[step]();
      expect(told(store.all())).toEqual(membersOf(plain));
    }
    await steps.open();
    expect(told(store.all())).toEqual(membersOf(plain));
    store.close();
  },
  30_000,
);
