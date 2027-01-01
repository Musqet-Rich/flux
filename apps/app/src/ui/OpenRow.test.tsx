// @vitest-environment happy-dom
import type { SessionState } from '@flux/protocol';
import { attachmentLimits } from '@flux/protocol';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';

const high = 40;
const scroller = (): Element | null => document.querySelector('.left .scroll');

// This page has no layout: the rows are below each other, and the list can be scrolled.
beforeEach(() => {
  vi.useFakeTimers({ now: noon });
  // Only a function knows which element it is asked of.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function at( // rules-allow: needs `this`
    this: Element,
  ) {
    const index = [...document.querySelectorAll('.left .row')].indexOf(this);
    const top = index === -1 ? 0 : index * high - Number(scroller()?.scrollTop);
    return new DOMRect(0, top, 300, index === -1 ? 10 * high : high);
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

const working = madeState({ run: 'working', since: 1 });
const asks = madeState({ run: 'needs_you', why: 'question', since: 9 });

const comes = (one: OpenPage, name: string, state: SessionState): void => {
  one.box(() => {
    one.seam.line.live('session', madeRow(name, { state }));
  });
};
const wait = (time: number): void => {
  act(() => {
    vi.advanceTimersByTime(time);
  });
};
const fire = (where: EventTarget | null | undefined, event: Event): void => {
  act(() => {
    where?.dispatchEvent(event);
  });
};
const pointer = (type: string, buttons: number): Event =>
  new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1, buttons });
const row = (name: string, button = '.main'): HTMLElement | null =>
  document.querySelector(`[data-session="${idOf(name)}"] ${button}`);
const topOf = (name: string): number | undefined =>
  row(name)?.closest('.row')?.getBoundingClientRect().top;
const scrolledTo = (top: number): Element => {
  const list = scroller();
  if (list === null) throw new Error('there is no list');
  list.scrollTop = top;
  return list;
};
// The parts of the list: the number beside the title, and the rows.
const parts = (): string[] =>
  [...document.querySelectorAll('.left section')].map((part) => {
    const rows = [...part.querySelectorAll('.main b')].map(({ textContent }) => textContent);
    return `${part.querySelector('h2 span')?.textContent ?? ''}: ${rows.join(' ')}`;
  });

const three = (isPhone = false): OpenPage =>
  openPage(
    ['a', 'open', 'c'].map((name) => madeRow(name, { state: working })),
    { open: idOf('open'), isPhone, features: [attachmentLimits.name, 'rename'] },
  );
const before = ['0: ', '3: a c open', '0: '];
const moved = ['1: open', '2: a c', '0: '];

test('stands under "Needs you" while it needs you and then goes back, with its chat still open', () => {
  const one = three();
  expect(parts()).toEqual(before);
  comes(one, 'open', asks);
  expect(parts()).toEqual(moved);
  comes(one, 'open', madeState({ run: 'working', since: 20 }));
  expect(parts()).toEqual(before);
  expect(one.parts.navigation.now()).toMatchObject({ session: idOf('open') });
  expect(row('open')?.getAttribute('aria-current')).toBe('true');
});

test('a press that began before is not moved away from, and its row goes three seconds later', () => {
  const one = three();
  fire(row('a'), pointer('pointerdown', 1));
  comes(one, 'open', asks);
  wait(5000);
  expect(parts()).toEqual(before);
  expect(one.page.textContent).toContain('The open session comes here in a moment.');
  fire(row('a'), pointer('pointerup', 0));
  wait(2999);
  expect(parts()).toEqual(before);
  wait(1);
  expect(parts()).toEqual(moved);
});

test('nor does it go back during a press', () => {
  const one = three();
  comes(one, 'open', asks);
  fire(row('open'), pointer('pointerdown', 1));
  comes(one, 'open', working);
  expect(parts()).toEqual(moved);
  fire(row('open'), pointer('pointercancel', 0));
  wait(3000);
  expect(parts()).toEqual(before);
});

test('waits while the operator types a new name, which stays as it was typed', () => {
  const one = three();
  one.box(() => {
    one.seam.line.entries(madeValue(21, 'box.info', { version: '3.0.0', features: ['rename'] }));
  });
  one.click('More for open');
  one.click('Rename…');
  const field = one.page.querySelector<HTMLInputElement>('.asked input');
  field?.focus();
  fire(field, new InputEvent('input', { bubbles: true }));
  comes(one, 'open', asks);
  wait(2999);
  expect(parts()).toEqual(before);
  wait(1);
  expect(parts()).toEqual(moved);
  expect(document.activeElement).toBe(field);
  // The button that it was asked with was made anew.
  one.click('Leave it as it is');
  expect(document.activeElement).toBe(row('open', '.ico'));
});

test('a menu that is left open gives the focus to the new button of its row', () => {
  const one = three();
  one.click('More for open');
  fire(row('open', '.ico'), new KeyboardEvent('keydown', { bubbles: true }));
  comes(one, 'open', asks);
  expect(parts()).toEqual(before);
  wait(3000);
  expect(parts()).toEqual(moved);
  const menu = one.page.querySelector('.menu');
  menu?.querySelector('button')?.focus();
  fire(menu, Object.assign(new Event('toggle'), { newState: 'closed' }));
  expect(one.page.querySelector('.menu')).toBeNull();
  expect(document.activeElement).toBe(row('open', '.ico'));
});

test('waits while the operator types in the search', () => {
  const one = three();
  one.click('Search');
  const field = document.querySelector('.search input');
  fire(field, new InputEvent('input', { bubbles: true }));
  comes(one, 'open', asks);
  wait(2999);
  expect(parts()).toEqual(before);
  wait(1);
  expect(parts()).toEqual(moved);
});

test.each(['.main', '.ico'])('the focus on its %s goes along, there and back', (button) => {
  const one = three();
  row('open', button)?.focus();
  const old = document.activeElement;
  comes(one, 'open', asks);
  expect(old?.isConnected).toBe(false);
  expect(document.activeElement).toBe(row('open', button));
  comes(one, 'open', working);
  expect(document.activeElement).toBe(row('open', button));
});

test('the focus on another row stays there', () => {
  const one = three();
  const other = row('c');
  other?.focus();
  comes(one, 'open', asks);
  expect(parts()).toEqual(moved);
  expect(document.activeElement).toBe(other);
});

test('what is in sight of a list that is scrolled down stays where it is', () => {
  const one = three();
  const list = scrolledTo(30);
  const top = topOf('a');
  comes(one, 'open', asks);
  expect(parts()).toEqual(moved);
  expect(topOf('a')).toBe(top);
  expect(list.scrollTop).toBe(30 + high);
  comes(one, 'open', working);
  expect(topOf('a')).toBe(top);
  expect(list.scrollTop).toBe(30);
});

// The first one in sight goes up in its part, or to another part.
test.each([
  ['moves too', madeState({ run: 'working', since: 30 })],
  ['leaves too', madeState({ run: 'needs_you', why: 'question', since: 3 })],
])('so does most of it if the first one in sight %s in the same change', (_name, state) => {
  const names = ['a', 'b', 'c', 'd', 'open'];
  const one = openPage(
    names.map((name) => madeRow(name, { state: working })),
    { open: idOf('open') },
  );
  scrolledTo(high + 10);
  expect(topOf('b')).toBe(-10);
  const tops = [topOf('c'), topOf('d')];
  one.box(() => {
    one.seam.line.live('session', madeRow('b', { state }));
    one.seam.line.live('session', madeRow('open', { state: asks }));
  });
  expect(parts()[0]).toMatch(/^[12]: open/u);
  expect([topOf('c'), topOf('d')]).toEqual(tops);
});

test('a list at its very top stays at its very top', () => {
  const one = three();
  comes(one, 'open', asks);
  expect(scroller()?.scrollTop).toBe(0);
});

test('settled by hand it goes there at once, and a new question brings it back to "Needs you"', () => {
  const one = three();
  one.click('More for open');
  fire(one.button('Settle'), new KeyboardEvent('keydown', { bubbles: true }));
  one.click('Settle');
  const settled = { place: 'settled', turn: 'turn-1' } as const;
  one.box(() => {
    const over = { state: madeState({ since: 5 }), place: settled };
    one.seam.line.live('session', madeRow('open', over));
  });
  expect(parts()).toEqual(['0: ', '2: a c', '1: open']);
  comes(one, 'open', asks);
  expect(parts()).toEqual(moved);
});

test('one in a team stays below its manager, which says that it needs you', () => {
  const member = { reportsTo: idOf('boss'), reportNeeds: 'operator' } as const;
  const rows = [
    madeRow('boss', { state: working }),
    madeRow('open', { ...member, state: working }),
  ];
  const one = openPage(rows, { open: idOf('open') });
  one.box(() => {
    one.seam.line.live('session', madeRow('open', { ...member, state: asks }));
  });
  expect(parts()).toEqual(['0: ', '1: boss open', '0: ']);
  expect(one.page.textContent).toContain('1 in a team needs you, below.');
});

test('on a phone the list shows it where it belongs, and lets a press end first', () => {
  const one = three(true);
  comes(one, 'open', asks);
  act(one.parts.navigation.back);
  expect(parts()).toEqual(moved);
  fire(row('a'), pointer('pointerdown', 1));
  comes(one, 'open', madeState({ run: 'working', since: 20 }));
  expect(parts()).toEqual(moved);
  fire(row('a'), pointer('pointerup', 0));
  wait(3000);
  // The newest in its part, as no chat is beside it that it was opened from.
  expect(parts()).toEqual(['0: ', '3: open a c', '0: ']);
});
