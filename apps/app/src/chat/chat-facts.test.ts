import { expect, test } from 'vitest';

import { idOf, madeRow, madeState } from '../../test/made-row.ts';
import { isSendKey } from './is-send-key.ts';
import { runningTurn } from './running-turn.ts';
import { scrollPlace } from './scroll-place.ts';
import { unseenTurn } from './unseen-turn.ts';
import { viewText } from './view-text.ts';

const row = (more: Parameters<typeof madeState>[0]): ReturnType<typeof madeRow> =>
  madeRow('one', { state: madeState(more) });

test('a turn that runs says what it does, and only a turn can be stopped', () => {
  const tool = { session: idOf('one'), turn: 'turn-1', name: 'Bash', title: 'npm test' };
  const running = { ...tool, id: 'k2', state: 'running' } as const;
  const tools = [{ ...tool, id: 'k1', title: 'old', state: 'done' } as const, running];
  const working = row({ run: 'working', doing: 'turn' });
  const writing = { turn: 'turn-1', text: 'x' };
  expect(runningTurn(working, { tools, writing })).toEqual({ doing: 'npm test', stops: 'turn-1' });
  expect(runningTurn(working, { tools: [], writing })?.doing).toBe('Writing');
  expect(runningTurn(working, { tools: [] })).toEqual({ doing: undefined, stops: 'turn-1' });
  // Of a turn that is over, copied late.
  const late = { tools: [{ ...running, turn: 'turn-0' }], writing: { turn: 'turn-0', text: 'x' } };
  expect(runningTurn(working, late)?.doing).toBeUndefined();
  const stopping = row({ run: 'working', doing: 'stop' });
  expect(runningTurn(stopping, { tools })).toEqual({ doing: undefined, stops: undefined });
  expect(runningTurn(row({}), { tools })).toBeUndefined();
  expect(runningTurn(madeRow('new', { state: null }), { tools })).toBeUndefined();
});

test('a turn is new to the operator once it has ended, until it was seen', () => {
  const turn = { id: 'turn-2', openedBy: 'message', ended: 5 } as const;
  expect(unseenTurn(row({ turn }))).toBe('turn-2');
  expect(unseenTurn({ ...row({ turn }), seen: 'turn-2' })).toBeUndefined();
  expect(unseenTurn(row({ turn: { ...turn, ended: null } }))).toBeUndefined();
  expect(unseenTurn(row({ turn: null }))).toBeUndefined();
});

test('Enter sends, but not with Shift, in the middle of a word or on a touch screen', () => {
  const enter = { key: 'Enter', shiftKey: false, isComposing: false };
  expect(isSendKey(enter, false)).toBe(true);
  expect(isSendKey(enter, true)).toBe(false);
  expect(isSendKey({ ...enter, shiftKey: true }, false)).toBe(false);
  expect(isSendKey({ ...enter, isComposing: true }, false)).toBe(false);
  expect(isSendKey({ ...enter, key: 'a' }, false)).toBe(false);
});

test('the end is at 0, and older ones are asked for two screens ahead', () => {
  expect(scrollPlace.isAtEnd({ scrollTop: -0.5 })).toBe(true);
  expect(scrollPlace.isAtEnd({ scrollTop: -30 })).toBe(false);
  const box = { scrollHeight: 5000, clientHeight: 1000 };
  expect(scrollPlace.isNearStart({ ...box, scrollTop: -1000 })).toBe(false);
  expect(scrollPlace.isNearStart({ ...box, scrollTop: -2500 })).toBe(true);
  // All of a short chat is in reach.
  expect(scrollPlace.isNearStart({ scrollTop: 0, scrollHeight: 500, clientHeight: 500 })).toBe(
    true,
  );
  expect(scrollPlace.kept(-400, 100, 60)).toBe(-440);
  expect(scrollPlace.kept(-10, 0, 50)).toBe(0);
});

test('says why there are no messages, or no newer ones', () => {
  expect(viewText({ state: 'ready', entries: [] })).toBeUndefined();
  expect(viewText({ state: 'catching_up', entries: [] })).toBeUndefined();
  expect(viewText({ state: 'loading', entries: [] })).toBe('Loading the messages.');
  expect(viewText({ state: 'failed', code: 'failed', entries: [] })).toBe(
    'The messages could not be loaded (failed). Flux asks again by itself.',
  );
  expect(viewText({ state: 'failed', code: 'closed', entries: [] })).toBe(
    'The messages could not be loaded (closed).',
  );
});
