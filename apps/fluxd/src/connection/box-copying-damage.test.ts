// @full-writes
import { expect, onTestFinished, test } from 'vitest';

import type { Person } from '../../test/people.ts';
import { person } from '../../test/people.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { logs } from '../log/test/logs.ts';
import type { Box } from '../open-box.ts';
import { openBox } from '../open-box.ts';
import { boxCopying } from './box-copying.ts';
import { type BoxesAwake, boxesAwake } from './boxes-awake.ts';

const now = (): number => 1000;

interface Spoilt {
  box: Box;
  others: BoxesAwake;
  // How many entries were given up, once all that is due is done.
  lost: () => Promise<number>;
  starts: () => void;
}

// A box with an entry that the disk has damaged.
const spoilt = async (...known: ['app' | 'full' | 'limited', Person][]): Promise<Spoilt> => {
  const folder = await tempFolder();
  const box = await openBox(folder);
  onTestFinished(box.close);
  const { store } = box.log;
  for (const [type, { key }] of known) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    await box.members.add({ key, type });
  }
  store.append([
    { kind: 'setting', body: { name: 'settle-after', value: 5 } },
    { kind: 'setting', body: { name: 'settle-after', value: 6 } },
  ]);
  logs.edit(folder, "UPDATE entries SET text = '{' WHERE seq = 2");
  const others = boxesAwake();
  return {
    box,
    others,
    lost: async () => {
      store.values('setting');
      await Promise.resolve();
      return store.odd().lost;
    },
    starts: () => {
      const { members } = box;
      const copying = boxCopying({ self: box.id, store, members, others, now, warn: () => {} });
      onTestFinished(copying.close);
    },
  };
};

const says = (features: string[]): Parameters<BoxesAwake['say']>[1] => ({
  awake: true,
  last: 1000,
  version: '3.0.0',
  features,
});

test('what is damaged is given up at once if no other box can have it', async () => {
  const gone = await person();
  const { box, starts, lost } = await spoilt(
    ['app', await person()],
    ['limited', await person()],
    ['full', gone],
  );
  box.members.remove(gone.id);
  starts();
  expect(await lost()).toBe(1);
});

test('a full box that is away may still have it', async () => {
  const { starts, lost } = await spoilt(['full', await person()]);
  starts();
  expect(await lost()).toBe(0);
});

test('one that turns out to copy nothing is not waited for, and one that copies is', async () => {
  const [old, other] = [await person(), await person()];
  const { others, starts, lost } = await spoilt(['full', old], ['full', other]);
  starts();
  others.say(other.id, says(['boxes']));
  others.say(old.id, says([]));
  expect(await lost()).toBe(0);
  others.say(other.id, says([]));
  expect(await lost()).toBe(1);
});
