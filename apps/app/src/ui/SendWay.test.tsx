// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { box as home } from '../../test/hand-line.ts';
import { idOf, madeRow, madeState } from '../../test/made-row.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const open = idOf('one');
const turn = { id: 't2', openedBy: 'message' } as const;
const working = { state: madeState({ run: 'working', doing: 'turn', turn }) };

const begin = (row: object = working, more: object = {}): OpenPage => {
  const one = openPage([madeRow('one', row)], { open, ...more });
  one.box(() => {
    one.parts.drafts.of(open).set('Hello');
  });
  return one;
};
const sent = ({ seam }: OpenPage): unknown[] =>
  seam.line.asked('command.send').map(({ params }) => (params as { args: unknown }).args);
const says = ({ page }: OpenPage): string | undefined =>
  page.querySelector('.way span')?.textContent;

const pointer = (one: OpenPage, type: string, more: PointerEventInit = {}): Event => {
  const event = new PointerEvent(type, { bubbles: true, cancelable: true, ...more });
  one.box(() => {
    one.button('Send').dispatchEvent(event);
  });
  return event;
};
const hold = (one: OpenPage): void => {
  pointer(one, 'pointerdown');
  act(() => {
    vi.advanceTimersByTime(600);
  });
};
const clickOf = (one: OpenPage): void => {
  one.box(() => {
    one
      .button('Send')
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  });
};

test('while the agent works, a button sends the other way, and it is said what each does', () => {
  const one = begin();
  expect(says(one)).toMatch(/^Send: the agent gets it as soon as it can/u);
  const about = one.button('Send').getAttribute('aria-describedby');
  expect(document.querySelector(`[id="${String(about)}"]`)?.textContent).toBe(says(one));
  one.click('Queue instead');
  expect(sent(one)).toEqual([{ message: { text: 'Hello' }, mode: 'queue' }]);
  expect(one.parts.drafts.of(open).now()).toBe('');
});

test('with the setting on queue it is the other way round', () => {
  const one = begin(working, { lastMode: 'queue', leaves: 'values.list' });
  one.box(() => {
    one.seam.line.live('session', madeRow('one', working));
  });
  expect(says(one)).toBe('Send: it waits for its turn.');
  one.click('Steer instead');
  expect(sent(one)).toMatchObject([{ mode: 'steer' }]);
});

test('holding Send down says what letting go does, does that, and does not send twice', () => {
  const one = begin();
  hold(one);
  expect(sent(one)).toEqual([]);
  expect(says(one)).toBe('Let go: it waits for its turn.');
  pointer(one, 'pointerup');
  clickOf(one);
  expect(sent(one)).toMatchObject([{ mode: 'queue' }]);
  expect(says(one)).toMatch(/^Send:/u);
});

test('a hold that the phone takes over sends nothing, and opens no menu', () => {
  const one = begin();
  hold(one);
  expect(pointer(one, 'contextmenu').defaultPrevented).toBe(true);
  pointer(one, 'pointercancel');
  pointer(one, 'pointerup');
  expect(sent(one)).toEqual([]);
  // A press of its own is an ordinary one again.
  pointer(one, 'pointerdown');
  pointer(one, 'pointerup');
  clickOf(one);
  expect(sent(one)).toMatchObject([{ mode: 'steer' }]);
});

const press = (more: KeyboardEventInit, isTouch: boolean): unknown[] => {
  const one = begin(working, { isTouch });
  one.box(() => {
    one.page
      .querySelector('textarea')
      ?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...more }),
      );
  });
  return sent(one);
};

test('Enter with Ctrl or Cmd sends the other way, also with a keyboard on a touch screen', () => {
  expect(press({ ctrlKey: true }, false)).toMatchObject([{ mode: 'queue' }]);
  expect(press({ metaKey: true }, true)).toMatchObject([{ mode: 'queue' }]);
  expect(press({}, false)).toMatchObject([{ mode: 'steer' }]);
});

test('with nothing at work and nothing waiting there is nothing to choose or to say', () => {
  const one = begin({});
  expect(one.page.querySelector('.way')).toBeNull();
  hold(one);
  pointer(one, 'pointerup');
  clickOf(one);
  expect(sent(one)).toMatchObject([{ mode: 'steer' }]);
});

test('a box that is away is said before the message goes', () => {
  const one = begin({});
  one.box(() => {
    one.seam.line.live('boxes', { box: home, awake: false });
  });
  expect(says(one)).toBe('Its box is away, so it waits until that is back.');
  expect(() => one.button('Queue instead')).toThrow('no button');
});

const nowIdle = (one: OpenPage): void => {
  one.box(() => {
    one.seam.line.live('session', madeRow('one', {}));
  });
};

test('after a long press Send still works once the agent is idle', () => {
  const one = begin();
  hold(one);
  pointer(one, 'pointerup');
  clickOf(one);
  nowIdle(one);
  one.box(() => {
    one.parts.drafts.of(open).set('Next');
  });
  pointer(one, 'pointerdown');
  pointer(one, 'pointerup');
  clickOf(one);
  expect(sent(one)).toMatchObject([
    { message: { text: 'Hello' }, mode: 'queue' },
    { message: { text: 'Next' }, mode: 'steer' },
  ]);
});

test('a turn that ends while Send is held leaves an ordinary send', () => {
  const one = begin();
  hold(one);
  nowIdle(one);
  pointer(one, 'pointerup');
  clickOf(one);
  expect(sent(one)).toMatchObject([{ message: { text: 'Hello' }, mode: 'steer' }]);
});

test('Enter that picks a word of the keyboard sends nothing, also with Ctrl', () => {
  expect(press({ ctrlKey: true, isComposing: true }, false)).toEqual([]);
});
