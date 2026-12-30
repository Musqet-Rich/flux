import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogStore } from './log-store.ts';
import type { LogWorld, Writer } from './test/logs.ts';
import { logs } from './test/logs.ts';

const mine = logs.session('me');
let world: LogWorld;
let store: LogStore;
beforeEach(() => {
  world = logs.world();
  store = world.open();
});
afterEach(() => {
  world.close();
});

const note = (by: Writer, history: unknown, of = mine, term = 1): string =>
  by.text('note', { text: 'cleared', history }, { session: of, term });
const state = (by: Writer, history: unknown, of = mine): string =>
  by.text('session.state', { run: 'finished', doing: 'none', history }, { session: of, term: 1 });
const taken = (by: Writer, box: string, cut: string, of = mine): string =>
  by.text(
    'session.owner',
    { box: logs.boxId(box), how: 'taken', position: { log: cut, seq: 1 } },
    { session: of, term: 2 },
  );

test('a session has one by its own name, and one for each time it was cleared', () => {
  expect(store.histories(mine)).toEqual(['s1']);
  const me = logs.writer('me');
  logs.give(store, note(me, 'second'), note(me, null), note(me, 5), note(me, '../x'));
  logs.give(store, note(me, 'third'), state(me, { id: 'fourth', after: 't' }));
  expect(store.histories(mine)).toEqual(['s1', 'second', 'third', 'fourth']);
});

test('one that this box never owned has none here, whatever it says', () => {
  const [limited, other] = [logs.writer('limited'), logs.writer('a')];
  const its = logs.session('limited');
  logs.give(store, note(limited, 'mine', its), state(limited, { id: 'mine', after: 't' }, its));
  expect(store.histories(its)).toEqual([]);
  const theirs = logs.session('a');
  logs.give(store, note(other, 'second', theirs));
  expect(store.histories(theirs)).toEqual([]);
  logs.give(store, taken(other, 'me', other.log, theirs));
  expect(store.histories(theirs)).toEqual(['s1', 'second']);
});

test('one that was taken over has those of every owner, also what the old one wrote too late', () => {
  const [me, a] = [logs.writer('me'), logs.writer('a')];
  logs.give(store, note(me, 'before'), taken(a, 'a', me.log), note(me, 'late'));
  // This one may write nothing in it.
  logs.give(store, note(logs.writer('limited'), 'nobody'), note(a, 'after', mine, 2));
  expect(new Set(store.histories(mine))).toEqual(new Set(['s1', 'before', 'late', 'after']));
});

test('one that another session of this box goes by is left out', () => {
  const [me, limited] = [logs.writer('me'), logs.writer('limited')];
  const other = logs.session('me', 's2');
  logs.give(store, note(me, 's2'), note(me, 'shared'), note(me, 'free'));
  logs.give(store, state(limited, { id: 'free', after: 't' }, logs.session('limited')));
  expect(store.histories(mine)).toEqual(['s1', 's2', 'shared', 'free']);
  logs.give(store, state(me, { id: 'shared', after: 't' }, other));
  expect(store.histories(mine)).toEqual(['s1', 'free']);
  // From before the other one was cleared for the last time.
  logs.give(store, note(me, 'free', other));
  expect(store.histories(mine)).toEqual(['s1']);
});
