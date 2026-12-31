// @full-writes
import { expect, onTestFinished, test } from 'vitest';

import { logs } from '../log/test/logs.ts';
import { keptRows } from './kept-rows.ts';
import { sessionRows } from './session-rows.ts';

test('damage that is met in the middle of a list is seen the next time in a row that was read before it', () => {
  const world = logs.world();
  onTestFinished(world.close);
  const store = world.open();
  const [first, last] = [logs.session('me', 's1'), logs.session('me', 's2')];
  const body = { agent: 'x', title: 'One', message: { text: 'x' } };
  const waits = {
    id: 'm',
    from: 'operator',
    mode: 'queue',
    status: 'waiting',
    message: body.message,
  };
  store.append([
    { kind: 'session.created', session: first, body },
    { kind: 'queue', session: first, term: 1, body: waits },
    { kind: 'session.created', session: last, body },
    { kind: 'msg.agent', session: last, term: 1, body: { turn: 't', text: 'x' } },
  ]);
  // What waits is only counted, so the first of the two is not noticed by itself.
  logs.edit(world.folder, "UPDATE entries SET text = '{' WHERE seq IN (2, 4)");
  const rows = keptRows(store);
  expect(rows.all()[0]?.queued).toBe(1);
  expect(rows.all()[0]?.queued).toBe(0);
  expect(rows.all()).toEqual(sessionRows(store));
});
