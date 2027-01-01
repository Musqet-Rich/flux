// @vitest-environment happy-dom
import { expect, test } from 'vitest';

import { jumpKeys } from './jump-keys.ts';

const start = (): {
  box: HTMLElement;
  press: (key: string, more?: KeyboardEventInit) => boolean;
  stop: () => void;
} => {
  const box = document.createElement('div');
  Object.defineProperty(box, 'scrollHeight', { value: 5000 });
  Object.defineProperty(box, 'clientHeight', { value: 400 });
  box.scrollTop = -700;
  const stop = jumpKeys(box);
  return {
    box,
    stop,
    press: (key, more = {}) =>
      box.dispatchEvent(new KeyboardEvent('keydown', { ...more, key, cancelable: true })),
  };
};

test.each([
  ['Home', false, -5000],
  ['ArrowUp', true, -5000],
  ['End', false, 0],
  ['ArrowDown', true, 0],
  ['PageUp', false, -1050],
  ['PageDown', false, -350],
  [' ', false, -350],
  ['ArrowUp', false, -740],
  ['ArrowDown', false, -660],
])('%s goes all the way in one go', (key, metaKey, place) => {
  const { box, press } = start();
  expect(press(key, { metaKey })).toBe(false);
  expect(box.scrollTop).toBe(place);
});

test.each([
  ['ArrowUp', { shiftKey: true }],
  ['a', {}],
  ['Home', { shiftKey: true }],
  ['End', { ctrlKey: true }],
  ['Home', { altKey: true }],
])('%s with %o is left to the browser', (key, more) => {
  const { box, press } = start();
  expect(press(key, more)).toBe(true);
  expect(box.scrollTop).toBe(-700);
});

test('Space with Shift goes a page up', () => {
  const { box, press } = start();
  expect(press(' ', { shiftKey: true })).toBe(false);
  expect(box.scrollTop).toBe(-1050);
});

test.each(['PageDown', ' ', 'ArrowDown'])('near the end "%s" goes to the end', (key) => {
  const { box, press } = start();
  box.scrollTop = -30;
  press(key);
  expect(box.scrollTop).toBe(0);
});

test('Space presses a button in it, and does not scroll', () => {
  const { box } = start();
  box.innerHTML = '<button></button>';
  const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
  expect(box.querySelector('button')?.dispatchEvent(space)).toBe(true);
  expect(box.scrollTop).toBe(-700);
});

test('Space on a link in it scrolls, as a link does nothing with it', () => {
  const { box } = start();
  box.innerHTML = '<a href="/">Guide</a>';
  const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
  expect(box.querySelector('a')?.dispatchEvent(space)).toBe(false);
  expect(box.scrollTop).toBe(-350);
});

test('a button in it passes the key on, a block of code that scrolls keeps it', () => {
  const { box } = start();
  box.innerHTML = '<pre></pre><button></button>';
  const pressIn = (name: string): void => {
    const [key, bubbles] = ['End', true];
    box.querySelector(name)?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles }));
  };
  pressIn('pre');
  expect(box.scrollTop).toBe(-700);
  pressIn('button');
  expect(box.scrollTop).toBe(0);
});

test('it hears nothing after it was stopped', () => {
  const { box, press, stop } = start();
  stop();
  press('End');
  expect(box.scrollTop).toBe(-700);
});

test('Space on code that can be pressed is not for the chat', () => {
  const { box } = start();
  const code = document.createElement('code');
  code.setAttribute('role', 'button');
  code.tabIndex = 0;
  box.append(code);
  const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
  expect(code.dispatchEvent(space)).toBe(true);
  expect(box.scrollTop).toBe(-700);
});
