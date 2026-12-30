// @full-writes
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogWorld } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

// SQLite only marks what is taken away as free, and has a side file besides. So these look into the
// files themselves.

const session = logs.session('a');

let world: LogWorld;
beforeEach(() => {
  world = logs.world();
});
afterEach(() => {
  world.close();
});

const files = (): string[] => logs.filesWith(world.folder, 'secret');

test('the words of an erased session are in no file, neither while the store is open nor later', () => {
  const by = logs.writer('a');
  const first = world.open({ now: () => 1e12 });
  const body = { turn: 't', text: `secret ${'x'.repeat(900)}` };
  const say = (): string => by.text('msg.agent', body, { session, term: 1 });
  logs.give(first, ...Array.from({ length: 50 }, say));
  first.close();
  const store = world.open({ now: () => 1e12 });
  logs.give(store, by.text('session.deleted', { deleted: true }, { session, time: 1 }));
  expect(files()).toContain('log.db');
  store.erase(session);
  expect(files()).toEqual([]);
  store.close();
  expect(files()).toEqual([]);
});

test('nor are the words that a joining box must leave behind', () => {
  const store = world.open();
  store.append([{ kind: 'setting', body: { name: 'send', value: 'queue', later: 'secret' } }]);
  expect(files()).toEqual(['log.db-wal']);
  store.keepSessionsOnly();
  expect(files()).toEqual([]);
});
