import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { noticeBoard } from './notice-board.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const texts = (board: ReturnType<typeof noticeBoard>): string[] =>
  board.now().map(({ text }) => text);

test('a new notice takes the place of the last, and has its own full time', () => {
  const board = noticeBoard();
  board.show({ text: 'one' });
  vi.advanceTimersByTime(3000);
  board.show({ text: 'two' });
  expect(texts(board)).toEqual(['two']);
  vi.advanceTimersByTime(4999);
  expect(texts(board)).toEqual(['two']);
  vi.advanceTimersByTime(1);
  expect(texts(board)).toEqual([]);
});

test('a refusal stays for its time, also when something else is done meanwhile', () => {
  const board = noticeBoard();
  board.show({ text: 'refused', isRefusal: true });
  vi.advanceTimersByTime(300);
  board.show({ text: 'done' });
  expect(texts(board)).toEqual(['refused', 'done']);
  // The same one again is there once.
  board.show({ text: 'refused', isRefusal: true });
  expect(texts(board)).toEqual(['refused']);
  vi.advanceTimersByTime(5000);
  expect(texts(board)).toEqual([]);
});

test('takes away the one that was closed only', () => {
  const board = noticeBoard();
  const refused = { text: 'refused', isRefusal: true };
  board.show(refused);
  board.keep({ text: 'waits' });
  board.take(refused);
  vi.advanceTimersByTime(9000);
  expect(texts(board)).toEqual(['waits']);
});
