// @vitest-environment happy-dom
import type { ReactElement } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { mount } from '../../test/mount.ts';
import { popovers } from '../../test/popovers.ts';
import { Tip } from './Tip.tsx';

popovers.add();
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const Buttons = (): ReactElement => (
  <>
    <button type="button" aria-label="Close details">
      <svg />
    </button>
    <button type="button" aria-label="Remove Harbour">
      Remove
    </button>
    <button type="button" aria-label="Attach files" data-tip="The box is too old for files">
      <svg />
    </button>
    <button type="button" aria-label="Model: Opus 5.6, the default">
      Opus 5.6
    </button>
    <button type="button">Settle</button>
    <button type="button" aria-label="Copied">
      <svg />
      <span className="unseen">Copied</span>
    </button>
    <Tip />
  </>
);

interface World {
  tip: () => string | undefined;
  over: (at: number, pointerType?: string, clientX?: number) => void;
  button: (at: number) => HTMLElement;
}
const world = (): World => {
  const page = mount(<Buttons />);
  const element = page.querySelector('.tip') as HTMLElement;
  const button = (at: number): HTMLElement => page.querySelectorAll('button')[at] as HTMLElement;
  return {
    button,
    tip: () => (popovers.isOpen(element) ? element.textContent : undefined),
    over: (at, pointerType = 'mouse', clientX = at + 1) => {
      const inside = button(at).firstElementChild ?? button(at);
      inside.dispatchEvent(
        new PointerEvent('pointerover', { bubbles: true, pointerType, clientX }),
      );
    },
  };
};

const press = (key: string): void => {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
};
const leave = (): void => {
  document.documentElement.dispatchEvent(new PointerEvent('pointerleave'));
};
// What a change of the page brings about comes a moment later.
const settled = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(1);
};

test('the name of an icon comes up once the mouse rests on it, and goes at a press', () => {
  const { over, tip, button } = world();
  over(0);
  vi.advanceTimersByTime(300);
  expect(tip()).toBeUndefined();
  vi.advanceTimersByTime(100);
  expect(tip()).toBe('Close details');
  button(0).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  expect(tip()).toBeUndefined();
});

test('nothing comes up if the mouse only passes, or for a finger', () => {
  const { over, tip } = world();
  over(0);
  vi.advanceTimersByTime(300);
  over(4);
  vi.advanceTimersByTime(1000);
  expect(tip()).toBeUndefined();
  over(0, 'touch');
  vi.advanceTimersByTime(1000);
  expect(tip()).toBeUndefined();
});

test.each([
  ['its name in full, if more is in it than can be read', 3, 'Model: Opus 5.6, the default'],
  ['what there is to say instead', 2, 'The box is too old for files'],
  ['what only a screen reader gets besides', 5, 'Copied'],
  ['nothing for a word that begins its name', 1, undefined],
  ['nothing for a button that has only its words', 4, undefined],
])('it says %s', (_, at, words) => {
  const { over, tip } = world();
  over(at);
  vi.advanceTimersByTime(400);
  expect(tip()).toBe(words);
});

test('it is there at once for the keyboard, and goes with it or at Escape', () => {
  const { button, tip } = world();
  const byKeys = vi.spyOn(HTMLElement.prototype, 'matches').mockReturnValue(true);
  press('Tab');
  button(0).focus();
  expect(tip()).toBe('Close details');
  press('Escape');
  expect(tip()).toBeUndefined();
  press('Tab');
  button(2).focus();
  expect(tip()).toBe('The box is too old for files');
  button(2).blur();
  expect(tip()).toBeUndefined();
  // Nor for a field, or for what the browser shows no ring at.
  press('Tab');
  byKeys.mockReturnValue(false);
  button(0).focus();
  expect(tip()).toBeUndefined();
  byKeys.mockRestore();
});

test('the name stays for the keyboard while the page moves below a mouse that lies still', () => {
  const { button, over, tip } = world();
  const byKeys = vi.spyOn(HTMLElement.prototype, 'matches').mockReturnValue(true);
  over(4, 'mouse', 70);
  press('Tab');
  button(0).focus();
  over(1, 'mouse', 70);
  expect(tip()).toBe('Close details');
  over(1, 'mouse', 71);
  expect(tip()).toBeUndefined();
  byKeys.mockRestore();
});

test('it goes as its button is scrolled away, and not as something else scrolls', () => {
  const { button, over, tip } = world();
  over(0);
  vi.advanceTimersByTime(400);
  button(4).dispatchEvent(new Event('scroll'));
  expect(tip()).toBe('Close details');
  button(0).parentElement?.dispatchEvent(new Event('scroll'));
  expect(tip()).toBeUndefined();
});

test('it comes up by a move with the keyboard, and not as a press of the mouse moves it after typing', () => {
  const { button, tip } = world();
  const byKeys = vi.spyOn(HTMLElement.prototype, 'matches').mockReturnValue(true);
  press('a');
  button(0).focus();
  expect(tip()).toBeUndefined();
  button(0).blur();
  press('Tab');
  button(4).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  button(0).focus();
  expect(tip()).toBeUndefined();
  byKeys.mockRestore();
});

test('it goes as the mouse leaves the window, also before it came up', () => {
  const { button, over, tip } = world();
  over(0);
  vi.advanceTimersByTime(400);
  // Out of something in it is not out of the window.
  button(0).firstElementChild?.dispatchEvent(new PointerEvent('pointerleave'));
  expect(tip()).toBe('Close details');
  leave();
  expect(tip()).toBeUndefined();
  over(0);
  vi.advanceTimersByTime(300);
  leave();
  vi.advanceTimersByTime(1000);
  expect(tip()).toBeUndefined();
});

test('it says what its button is called now, and goes as that has nothing more to say', async () => {
  const { button, over, tip } = world();
  over(0);
  vi.advanceTimersByTime(400);
  button(0).setAttribute('aria-label', 'Run');
  await settled();
  expect(tip()).toBe('Run');
  button(0).append('Run');
  await settled();
  expect(tip()).toBeUndefined();
  // No more is looked for from then on.
  button(0).textContent = '';
  await settled();
  expect(tip()).toBeUndefined();
});

test('it goes with its button, and does not come up for one that is gone', async () => {
  const { button, over, tip } = world();
  // Not one of React's, so that it can be taken away here.
  const place = button(4);
  const own = document.createElement('button');
  own.setAttribute('aria-label', 'Stop');
  place.append(own);
  const at = [...document.querySelectorAll('button')].indexOf(own);
  over(at);
  vi.advanceTimersByTime(400);
  expect(tip()).toBe('Stop');
  own.remove();
  await settled();
  expect(tip()).toBeUndefined();
  place.append(own);
  over(at);
  own.remove();
  vi.advanceTimersByTime(1000);
  expect(tip()).toBeUndefined();
});

test('it goes as its button moves though nothing scrolled, and stays as something else changes', async () => {
  const { button, tip } = world();
  const byKeys = vi.spyOn(HTMLElement.prototype, 'matches').mockReturnValue(true);
  press('Tab');
  button(0).focus();
  button(4).append('d');
  await settled();
  expect(tip()).toBe('Close details');
  // A line came in below it, in a chat that counts from its end.
  vi.spyOn(button(0), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -24, 44, 44));
  button(4).append('.');
  await settled();
  expect(tip()).toBeUndefined();
  byKeys.mockRestore();
});

test('it goes as its button loses the keyboard and the browser does not say so', async () => {
  const { button, tip } = world();
  const byKeys = vi.spyOn(HTMLElement.prototype, 'matches').mockReturnValue(true);
  press('Tab');
  button(0).focus();
  expect(tip()).toBe('Close details');
  // WebKit, for a button that is taken out and put back in one go.
  const active = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(document.body);
  button(4).append('.');
  await settled();
  expect(tip()).toBeUndefined();
  active.mockRestore();
  byKeys.mockRestore();
});

test('the page is watched only while a name is up', () => {
  const { button, over } = world();
  const begins = vi.spyOn(MutationObserver.prototype, 'observe');
  const ends = vi.spyOn(MutationObserver.prototype, 'disconnect');
  over(0);
  expect(begins).not.toHaveBeenCalled();
  vi.advanceTimersByTime(400);
  expect(begins).toHaveBeenCalledOnce();
  ends.mockClear();
  button(0).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  expect(ends).toHaveBeenCalled();
  begins.mockRestore();
  ends.mockRestore();
});
