import { expect, test } from 'vitest';

import { leftOpen } from './left-open.ts';
import type { SessionLog } from './session-log.ts';

const said = (id: string, turn: string): unknown => ({
  kind: 'msg.user',
  body: { id, turn, text: id },
});

// The newest first, as `chat` gives them. Of each: the turn it is of, and what its end names.
const foundIn = (...turns: readonly [string, readonly string[], readonly string[]][]): string[] => {
  const ids = turns.flatMap(([, given]) => given);
  const log = {
    state: () => ({ doing: 'none' }),
    given: () => ids.map((id) => ({ id })),
    chat: () =>
      turns.flatMap(([turn, given, read]) =>
        [{ kind: 'turn.ended', body: { read } }, given.map((id) => said(id, turn))].flat(),
      ),
  };
  return leftOpen(log as unknown as SessionLog).given.map(({ item }) => item.id);
};

test('one that was given before a settled one, and is not settled itself, is found', () => {
  expect(foundIn(['b', ['late', 'early', 'first'], ['late', 'first']])).toEqual(['early']);
  // It was given in the turn before the last.
  expect(foundIn(['b', ['last'], []], ['a', ['early', 'first'], ['first']])).toEqual([
    'early',
    'last',
  ]);
  expect(foundIn(['b', ['last'], ['last']], ['a', ['old'], []])).toEqual([]);
});

test('only as much of the chat is read as is needed, however long it is', () => {
  let count = 0;
  const log = {
    state: () => ({ doing: 'none' }),
    given: () => [],
    *chat(): Generator {
      while (count < 1000) {
        count += 1;
        yield { kind: 'turn.ended', body: { read: [`message ${count}`] } };
        yield {
          kind: 'msg.user',
          body: { id: `message ${count}`, turn: `turn ${count}`, text: 'hello' },
        };
      }
    },
  };
  const left = leftOpen(log as unknown as SessionLog);
  expect(left).toEqual({ turn: undefined, said: '', given: [], hasHistory: true });
  expect(count).toBe(2);
});

test('reports that were given without a text are no message, so they do not come back', () => {
  const log = {
    state: () => ({ doing: 'turn', turn: { id: 'b', openedBy: 'message' } }),
    given: () => [{ id: 'hello' }, { id: 'reports', what: 'reports_read', turn: 'b' }],
    chat: () => [said('hello', 'b')],
  };
  const { given } = leftOpen(log as unknown as SessionLog);
  expect(given.map(({ item }) => item.id)).toEqual(['hello']);
});
