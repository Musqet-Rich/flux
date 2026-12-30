// @full-writes
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogWorld } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

// Entries that a member meaning harm might write. Whatever they hold, they are kept, have no
// effect, and hold up neither their log nor what came with them.

let world: LogWorld;
beforeEach(() => {
  world = logs.world();
});
afterEach(() => {
  world.close();
});

const odd: unknown[] = [{ toString: 1, valueOf: 1 }, { toJSON: 1 }, ['a'], true, null, 1e300, ''];
const kinds: [string, string][] = [
  ['setting', 'name'],
  ['push.target', 'app'],
  ['command', 'id'],
  ['command.result', 'id'],
  ['queue', 'id'],
  ['choices', 'turn'],
  ['session.mark', 'name'],
  ['report', 'id'],
  ['account', 'id'],
  ['account.state', 'account'],
  ['session.owner', 'position'],
];

test.each(['b', 'limited'])('from %s, whatever says which value it is', (box) => {
  const store = world.open();
  const [by, other] = [logs.writer(box), logs.writer('c')];
  const session = logs.session(box);
  const wicked = kinds.flatMap(([kind, name]) =>
    odd.flatMap((value) => [
      by.text(kind, { [name]: value }),
      by.text(kind, { [name]: value }, { session, term: 1 }),
    ]),
  );
  const good = other.text('setting', { name: 'send', value: 'queue' });
  const last = by.text('box.info', { version: '3', features: [] });
  logs.give(store, ...wicked, good, last);
  expect(store.last(by.log)).toBe(wicked.length + 1);
  expect(store.values('setting')).toMatchObject([{ body: { value: 'queue' } }]);
  expect(store.values('box.info')).toHaveLength(1);
  expect(store.page({ session, seen: {} })).toMatchObject({ entries: [] });

  const before = [store.odd(), logs.table(world.folder, 'd_facts')];
  store.close();
  const again = world.open({ version: '3.0.1' });
  expect([again.odd(), logs.table(world.folder, 'd_facts')]).toEqual(before);
});
