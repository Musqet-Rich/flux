// @full-writes
import { expect, onTestFinished, test } from 'vitest';

import type { Person } from '../test/people.ts';
import { person } from '../test/people.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { logs } from './log/test/logs.ts';
import { mendFromOthers } from './mend-from-others.ts';
import type { Box } from './open-box.ts';
import { openBox } from './open-box.ts';

interface Spoilt {
  box: Box;
  // How many entries were given up, once all that is due is done.
  lost: () => Promise<number>;
  mend: () => void;
}

// A box with an entry that the disk has damaged.
const spoilt = async (...others: ['app' | 'full' | 'limited', Person][]): Promise<Spoilt> => {
  const folder = await tempFolder();
  const box = await openBox(folder);
  onTestFinished(box.close);
  const { store } = box.log;
  for (const [type, { key }] of others) {
    // oxlint-disable-next-line eslint/no-await-in-loop
    await box.members.add({ key, type });
  }
  store.append([
    { kind: 'setting', body: { name: 'settle-after', value: 5 } },
    { kind: 'setting', body: { name: 'settle-after', value: 6 } },
  ]);
  logs.edit(folder, "UPDATE entries SET text = '{' WHERE seq = 2");
  return {
    box,
    lost: async () => {
      store.values('setting');
      await Promise.resolve();
      return store.odd().lost;
    },
    mend: () => {
      onTestFinished(mendFromOthers({ self: box.id, store, members: box.members, warn: () => {} }));
    },
  };
};

test('what is damaged is given up at once if no other box can have it', async () => {
  const gone = await person();
  const { box, mend, lost } = await spoilt(
    ['app', await person()],
    ['limited', await person()],
    ['full', gone],
  );
  box.members.remove(gone.id);
  mend();
  expect(await lost()).toBe(1);
});

test('a full box that is away may still have it', async () => {
  const { mend, lost } = await spoilt(['full', await person()]);
  mend();
  expect(await lost()).toBe(0);
});
