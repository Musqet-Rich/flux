// @vitest-environment happy-dom
import type { SessionRow } from '@flux/protocol';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';

const high = 40;

// This page has no layout: the rows are below each other, each as high as the next.
beforeEach(() => {
  vi.useFakeTimers({ now: noon });
  // Only a function knows which element it is asked of.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function at( // rules-allow: needs `this`
    this: Element,
  ) {
    const top = [...document.querySelectorAll('[data-session]')].indexOf(this) * high;
    return new DOMRect(0, Math.max(0, top), 300, this.matches('.scroll') ? 4000 : high);
  });
});
// Nor has it popovers.
beforeAll(() => {
  Object.assign(HTMLElement.prototype, {
    showPopover: vi.fn<() => void>(),
    hidePopover: vi.fn<() => void>(),
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const asks = (name: string, since: number, more: Partial<SessionRow> = {}): SessionRow =>
  madeRow(name, { state: madeState({ run: 'needs_you', since }), ...more });
const three = [asks('a', 30), asks('b', 20), asks('c', 10)];

const titles = ({ page }: OpenPage): (string | null)[] =>
  [...page.querySelectorAll('[data-session] .main b')].map(({ textContent }) => textContent);
const main = ({ page }: OpenPage, name: string): Element => {
  const found = page.querySelector(`[data-session="${idOf(name)}"] .main`);
  if (found === null) throw new Error(`no row ${name}`);
  return found;
};
const pointer = (type: string, y: number, more: PointerEventInit = {}): Event =>
  new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    isPrimary: true,
    pointerId: 1,
    pointerType: 'mouse',
    buttons: 1,
    clientX: 50,
    clientY: y,
    ...more,
  });
const fire = (where: EventTarget, event: Event): Event => {
  act(() => {
    where.dispatchEvent(event);
  });
  return event;
};
const marked = ({ page }: OpenPage): string | undefined => {
  const at = page.querySelector<HTMLElement>('[data-drop]');
  return at === null
    ? undefined
    : `${String(at.dataset['drop'])} ${String(at.querySelector('b')?.textContent)}`;
};
const asked = ({ seam }: OpenPage): unknown[] =>
  seam.line.asked('value.set').map(({ params }) => params);
const orderOf = (name: string, value: number): unknown[] => [
  { kind: 'session.mark', session: idOf(name), body: { name: 'order', value }, stamp: null },
];
const wait = (time: number): void => {
  act(() => {
    vi.advanceTimersByTime(time);
  });
};

test('a mouse drags a row at once, and the click that follows does not open it', async () => {
  const one = openPage(three);
  const open = vi.spyOn(one.parts.navigation, 'open');
  fire(main(one, 'c'), pointer('pointerdown', 100));
  fire(globalThis.window, pointer('pointermove', 97));
  expect(marked(one)).toBeUndefined();
  fire(globalThis.window, pointer('pointermove', 50));
  expect(marked(one)).toBe('before b');
  fire(globalThis.window, pointer('pointerup', 50));
  fire(main(one, 'c'), new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  await one.settled();
  expect(open).not.toHaveBeenCalled();
  expect(marked(one)).toBeUndefined();
  expect(asked(one)).toEqual(orderOf('c', -25));
  // Before the box has said anything.
  expect(titles(one)).toEqual(['a', 'c', 'b']);
  // The next click is an ordinary one.
  fire(main(one, 'c'), pointer('pointerdown', 50));
  fire(globalThis.window, pointer('pointerup', 50));
  fire(main(one, 'c'), new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  expect(open).toHaveBeenCalledWith(idOf('c'));
});

test('a finger scrolls, unless it was held still for a while first', async () => {
  const one = openPage(three, { isPhone: true });
  const touch = { pointerType: 'touch' };
  const scrolls = (): boolean =>
    !fire(main(one, 'a'), new Event('touchmove', { bubbles: true, cancelable: true }))
      .defaultPrevented;
  fire(main(one, 'a'), pointer('pointerdown', 10, touch));
  fire(globalThis.window, pointer('pointermove', 30, touch));
  wait(1000);
  expect(marked(one)).toBeUndefined();
  expect(scrolls()).toBe(true);

  fire(main(one, 'a'), pointer('pointerdown', 10, touch));
  fire(globalThis.window, pointer('pointermove', 18, touch));
  wait(499);
  expect(marked(one)).toBeUndefined();
  wait(1);
  expect(marked(one)).toBe('before b');
  expect(scrolls()).toBe(false);
  fire(globalThis.window, pointer('pointermove', 300, touch));
  expect(marked(one)).toBe('after c');
  fire(globalThis.window, pointer('pointerup', 300, touch));
  await one.settled();
  expect(titles(one)).toEqual(['b', 'c', 'a']);
  expect(asked(one)).toEqual(orderOf('a', 990));
});

test('Escape, a lost pointer or letting go where it was changes nothing', async () => {
  const one = openPage(three);
  const drag = (): void => {
    fire(main(one, 'a'), pointer('pointerdown', 10));
    fire(globalThis.window, pointer('pointermove', 90));
    expect(marked(one)).toBe('before c');
  };
  drag();
  fire(document.body, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // secrets-allow: a key of the keyboard
  expect(marked(one)).toBeUndefined();
  fire(globalThis.window, pointer('pointerup', 90));
  drag();
  fire(globalThis.window, pointer('pointercancel', 90));
  drag();
  // Let go outside the page.
  fire(globalThis.window, pointer('pointermove', 90, { buttons: 0 }));
  drag();
  fire(globalThis.window, pointer('pointermove', 12));
  fire(globalThis.window, pointer('pointerup', 12));
  await one.settled();
  expect(asked(one)).toEqual([]);
});

test('a row that comes in during a drag does not change where it goes', async () => {
  const one = openPage(three);
  fire(main(one, 'a'), pointer('pointerdown', 10));
  fire(globalThis.window, pointer('pointermove', 90));
  one.box(() => {
    one.seam.line.live('session', asks('new', 40));
  });
  expect(marked(one)).toBe('before c');
  fire(globalThis.window, pointer('pointerup', 90));
  await one.settled();
  expect(titles(one)).toEqual(['new', 'b', 'a', 'c']);
});

test('one that leaves its group during a drag is not put anywhere, and that is said', async () => {
  const one = openPage(three);
  fire(main(one, 'a'), pointer('pointerdown', 10));
  fire(globalThis.window, pointer('pointermove', 90));
  // There is another one where it goes.
  one.box(() => {
    one.seam.line.live('session', madeRow('busy', { state: madeState({ run: 'working' }) }));
    one.seam.line.live('session', madeRow('a', { state: madeState({ run: 'working' }) }));
  });
  expect(marked(one)).toBeUndefined();
  fire(globalThis.window, pointer('pointerup', 90));
  await one.settled();
  expect(asked(one)).toEqual([]);
  expect(one.page.textContent).toContain('Not moved. The list changed just then.');
});

test('goes back to where it was if the box refuses, and says so', async () => {
  const one = openPage(three);
  const key = { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }; // secrets-allow: a key of the keyboard
  expect(main(one, 'a').getAttribute('aria-keyshortcuts')).toBe('Alt+ArrowUp Alt+ArrowDown');
  fire(main(one, 'a'), new KeyboardEvent('keydown', key));
  await one.settled();
  expect(titles(one)).toEqual(['b', 'a', 'c']);
  expect(one.page.textContent).toContain('a is now 2 of 3');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('value.set'), 'newer');
  });
  await one.settled();
  await one.settled();
  expect(titles(one)).toEqual(['a', 'b', 'c']);
  expect(one.page.textContent).toContain('It was changed somewhere else just now.');
  // Without Alt the arrows are for the page.
  fire(main(one, 'a'), new KeyboardEvent('keydown', { ...key, altKey: false }));
  expect(asked(one)).toHaveLength(1);
});

test('one in a team has a menu and cannot be dragged', () => {
  const one = openPage([...three, asks('member', 5, { reportsTo: idOf('b') })], {
    open: idOf('member'),
  });
  fire(main(one, 'member'), pointer('pointerdown', 10));
  fire(globalThis.window, pointer('pointermove', 90));
  expect(marked(one)).toBeUndefined();
  one.click('More for member');
  expect(one.button('Settle')).toBeDefined();
  expect(() => one.button('Move up')).toThrow('there is no button');
});

test('is deleted from the menu once that was asked and answered', async () => {
  const one = openPage(three);
  one.click('More for b');
  one.click('Delete…');
  expect(one.page.querySelector('dialog:not(.new-menu)')?.textContent).toContain('Delete “b”?');
  // A second tap can hit what has just come.
  one.click('Delete');
  expect(asked(one)).toEqual([]);
  one.click('Keep it');
  expect(one.page.querySelector('dialog:not(.new-menu)')).toBeNull();
  one.click('More for b');
  one.click('Delete…');
  wait(600);
  one.click('Delete');
  await one.settled();
  const change = { kind: 'session.deleted', session: idOf('b') };
  expect(asked(one)).toEqual([{ ...change, body: { deleted: true }, stamp: null }]);
  expect(one.page.querySelector('dialog:not(.new-menu)')).toBeNull();
});

test('what was deleted is below, folded, and can be brought back', async () => {
  const gone = madeRow('gone', { deleted: noon, stamps: { deleted: 6 } });
  const one = openPage([...three, gone]);
  expect(one.page.textContent).not.toContain('days left');
  one.click('Recently deleted 1');
  expect(one.page.textContent).toContain('gone7 days left');
  one.click('Bring back gone');
  await one.settled();
  const change = { kind: 'session.deleted', session: idOf('gone') };
  expect(asked(one)).toEqual([{ ...change, body: { deleted: false }, stamp: 6 }]);
});
