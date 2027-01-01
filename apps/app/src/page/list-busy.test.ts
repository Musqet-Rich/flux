// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { listBusy } from './list-busy.ts';

const busy = listBusy();
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML =
    '<nav class="left"><header><i></i></header>' +
    '<div class="scroll"><button>row</button><dialog><input></dialog></div></nav>' +
    '<dialog class="search"><input></dialog><main><textarea></textarea></main>';
  stop = busy.follow(document);
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

const fire = (where: string, type: string, buttons = 0): void => {
  document.querySelector(where)?.dispatchEvent(new PointerEvent(type, { bubbles: true, buttons }));
};
const isBusyAfter = (time: number): boolean => {
  vi.advanceTimersByTime(time);
  return busy.isBusy.now();
};

test.each([
  ['.left button', 'keydown'],
  ['.left button', 'wheel'],
  ['.left button', 'touchmove'],
  ['.left input', 'input'],
  ['.search input', 'keydown'],
  ['.search input', 'input'],
])('in %s a %s counts for three seconds, and each one anew', (where, type) => {
  fire(where, type);
  expect(isBusyAfter(2999)).toBe(true);
  fire(where, type);
  expect(isBusyAfter(2999)).toBe(true);
  expect(isBusyAfter(1)).toBe(false);
});

test.each(['pointerdown', 'keydown', 'input', 'wheel'])('a %s in the chat does not', (type) => {
  fire('textarea', type);
  expect(busy.isBusy.now()).toBe(false);
});

test.each(['pointerup', 'pointercancel'])(
  'a press counts until three seconds after its %s',
  (type) => {
    fire('.left button', 'pointerdown', 1);
    expect(isBusyAfter(9999)).toBe(true);
    // It may have left the list by then.
    fire('textarea', 'pointermove', 1);
    expect(isBusyAfter(9999)).toBe(true);
    fire('textarea', type);
    expect(isBusyAfter(2999)).toBe(true);
    expect(isBusyAfter(1)).toBe(false);
  },
);

const finger = (where: EventTarget | null, type: string, left = 0): void => {
  const event = new PointerEvent(type, { bubbles: true, pointerType: 'touch' });
  where?.dispatchEvent(Object.assign(event, { touches: { length: left } }));
};
const rowOf = (): Element | null => document.querySelector('.left button');

test.each(['touchend', 'touchcancel'])(
  'a finger that scrolls and then lies still is down until its %s',
  (type) => {
    finger(rowOf(), 'pointerdown');
    finger(rowOf(), 'touchmove', 1);
    finger(rowOf(), 'pointercancel', 1);
    expect(isBusyAfter(9000)).toBe(true);
    // Another finger is still down.
    finger(rowOf(), type, 1);
    expect(isBusyAfter(999)).toBe(true);
    finger(rowOf(), type);
    expect(isBusyAfter(2999)).toBe(true);
    expect(isBusyAfter(1)).toBe(false);
  },
);

test('it ends too if the row is gone by then, or the last finger was not in the list', () => {
  const row = rowOf();
  finger(row, 'pointerdown');
  finger(row, 'pointercancel', 1);
  row?.remove();
  finger(row, 'touchend');
  expect(isBusyAfter(3000)).toBe(false);
  finger(document.querySelector('.left input'), 'pointerdown');
  finger(document.querySelector('textarea'), 'touchend');
  expect(isBusyAfter(3000)).toBe(false);
});

test('a press on a button beside the list, such as New, does not count', () => {
  fire('.left header i', 'pointerdown', 1);
  expect(busy.isBusy.now()).toBe(false);
});

test('and after ten seconds if nobody says that it was lifted', () => {
  finger(rowOf(), 'pointerdown');
  finger(rowOf(), 'pointercancel', 1);
  expect(isBusyAfter(9999)).toBe(true);
  expect(isBusyAfter(1)).toBe(false);
});

test('a press whose end nobody heard of ends by itself', () => {
  fire('.left button', 'pointerdown', 1);
  expect(isBusyAfter(10_000)).toBe(false);
  fire('.left button', 'pointerdown', 1);
  fire('textarea', 'pointermove', 0);
  expect(isBusyAfter(3000)).toBe(false);
  // Moves without a button are no press.
  fire('.left button', 'pointermove', 0);
  expect(busy.isBusy.now()).toBe(false);
});

test('is over at once when told so, and when nobody listens any more', () => {
  fire('.left button', 'keydown');
  busy.rest();
  expect(busy.isBusy.now()).toBe(false);
  fire('.left button', 'keydown');
  stop();
  expect(busy.isBusy.now()).toBe(false);
  fire('.left button', 'keydown');
  expect(busy.isBusy.now()).toBe(false);
});
