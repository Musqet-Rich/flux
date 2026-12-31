import { expect, onTestFinished, test } from 'vitest';

import { BOX, boxLog } from '../../test/box-log.ts';
import { openedBy } from '../../test/opened-by.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { logs } from './test/logs.ts';

test('names when sessions of this box opened others, and not those of other boxes', async () => {
  let now = 1000;
  const { store } = boxLog(await tempFolder(), () => now);
  onTestFinished(store.close);
  openedBy(store, `${BOX}-lead`, 2);
  now = 2000;
  openedBy(store, `${BOX}-lead`, 1);
  openedBy(store, undefined, 5);
  const other = logs.writer('other');
  const session = logs.session('other');
  const body = { agent: 'claude', title: 'x', message: { text: 'x' }, reportsTo: null };
  const id = crypto.randomUUID();
  const order = { id, to: logs.boxId('other'), name: 'session.open', args: body, until: 1 };
  const by = { by: `session:${logs.session('other', 'lead')}`, term: 1 };
  logs.give(
    store,
    other.text('command', { ...order, ...by }, { time: 1500 }),
    other.text('session.created', body, { session, time: 1500 }),
    other.text('command.result', { id, state: 'done', answer: { session } }, { time: 1500 }),
  );
  expect(store.openedBySessions(0)).toEqual([1000, 1000, 2000]);
  expect(store.openedBySessions(1000)).toEqual([2000]);
  expect(store.openedBySessions(2000)).toEqual([]);
});
