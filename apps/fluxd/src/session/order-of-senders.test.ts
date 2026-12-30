import { expect, test } from 'vitest';

import { aFile } from '../../test/a-file.ts';
import { managedIn, obeys } from '../../test/managed-in.ts';
import { orderedWorld } from '../../test/ordered-world.ts';
import { runningBox } from '../../test/running-box.ts';
import { withFile } from '../../test/with-file.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// What goes first in a real box when the operator and a manager both sent something, also while files are
// on their way (6-director, 3.3).

const minute = 60_000;

test('the operator goes before an order that waited longer', async () => {
  const { operator, lead, gave, over, told } = await orderedWorld();
  lead({ text: 'order' });
  operator({ text: 'mine' });
  over();
  await gave(2);
  over();
  await gave(3);
  expect(told()).toEqual(['begin', 'mine', 'order']);
});

test('an older order does not wait for the file of the operator', async () => {
  const { operator, lead, comes, gave, over, told } = await orderedWorld();
  const file = aFile('abc');
  lead({ text: 'order' });
  operator(withFile('mine', file));
  operator({ text: 'about the file' });
  over();
  await gave(2);
  expect(told()).toEqual(['begin', 'order']);
  comes(file);
  over();
  await gave(3);
  over();
  await gave(4);
  expect(told()).toEqual(['begin', 'order', 'mine', 'about the file']);
});

test('of two orders the second waits for the file of the first, and the operator does not', async () => {
  const { operator, lead, comes, gave, over, told } = await orderedWorld();
  const file = aFile('abc');
  lead(withFile('first', file));
  lead({ text: 'second' });
  over();
  operator({ text: 'mine' });
  await gave(2);
  over();
  expect(told()).toEqual(['begin', 'mine']);
  comes(file);
  await gave(3);
  over();
  await gave(4);
  expect(told()).toEqual(['begin', 'mine', 'first', 'second']);
});

test('after 10 minutes the other orders go without it, in their order', async () => {
  const { lead, comes, pass, gave, over, told } = await orderedWorld();
  const file = aFile('abc');
  lead(withFile('first', file));
  lead({ text: 'second' });
  lead({ text: 'third' });
  over();
  pass(10 * minute - 1);
  expect(told()).toEqual(['begin']);
  pass(1);
  await gave(2);
  comes(file);
  over();
  await gave(3);
  over();
  await gave(4);
  expect(told()).toEqual(['begin', 'second', 'first', 'third']);
});

test('an order lets go of all that a Stop holds, and all of it runs in the one order', async () => {
  const box = await runningBox(scriptedAgent(obeys));
  const { session, order, begin, stops } = managedIn(box);
  await begin('wait');
  const item = { from: 'flux', what: 'wake', mode: 'queue', status: 'waiting' } as const;
  const body = { id: crypto.randomUUID(), ...item, message: { text: 'news' } };
  box.store.append([{ kind: 'queue', session, term: 1, body }]);
  order('first');
  box.send(session, 'mine');
  stops.operator();
  await box.turns(session, 1);
  expect(box.queue(session).map(({ status }) => status)).toEqual(['held', 'held', 'held']);
  order('second');
  await box.turns(session, 5);
  const texts = box.bodies('msg.user', session).map(({ text }) => text);
  expect(texts).toEqual(['wait', 'mine', 'first', 'second', 'news']);
});
