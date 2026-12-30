// @vitest-environment happy-dom
import type { SessionRow } from '@flux/protocol';
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const rows = (): SessionRow[] => [
  madeRow('lead', { reportsTo: 'director' }),
  madeRow('a', { reportsTo: idOf('lead'), state: madeState({ run: 'working' }) }),
  madeRow('b', { reportsTo: idOf('lead'), queued: 1 }),
];
const start = (): OpenPage =>
  openPage(rows(), { open: idOf('lead'), isDetails: true, isRoomy: true });
const question = ({ page }: OpenPage): HTMLElement | null => page.querySelector('dialog.asked');
const text = (one: OpenPage): string => question(one)?.textContent ?? '';
const asked = ({ seam }: OpenPage): unknown[] =>
  seam.line
    .asked('value.set')
    .map(({ params }) => (params as { session: string }).session.slice(idOf('').length));
// Once it has been in sight for a while.
const press = (one: OpenPage, name: string): void => {
  act(() => {
    vi.advanceTimersByTime(600);
  });
  one.click(name);
};
const settled = (name: string): SessionRow =>
  madeRow(name, {
    reportsTo: idOf('lead'),
    place: { place: 'settled', turn: 'turn-1', at: noon },
  });

test('it names each Builder and what happens to it, and a tap too soon does nothing', () => {
  const one = start();
  one.click('Settle');
  expect(asked(one)).toEqual([]);
  expect(text(one)).toContain('Settle “lead” with its 2 Builders?');
  const items = [...one.page.querySelectorAll('dialog.asked li')].map((li) => li.textContent);
  expect(items).toEqual([
    'a: It is at work, and settles when that is done. If it needs somebody then, it stays open.',
    'b: 1 message is still given to it, and it opens again for that.',
    'lead (the Lead): Nothing is under way in it.',
  ]);
  one.click('Settle with its 2 Builders');
  expect(asked(one)).toEqual([]);
  one.click('Leave them open');
  expect(question(one)).toBeNull();
  expect(asked(one)).toEqual([]);
});

test('Delete asks about the whole team as well, and says until when it can be undone', () => {
  const one = start();
  one.click('Delete…');
  expect(text(one)).toContain('Delete “lead” with its 2 Builders?');
  expect(text(one)).toContain('For 7 days you can bring them back');
  press(one, 'Delete with its 2 Builders');
  expect(asked(one)).toEqual(['a', 'b']);
  expect(one.button('Deleting').getAttribute('aria-disabled')).toBe('true');
});

test('a Builder that comes while it is asked is named, and a tap at that moment does not count', () => {
  const one = start();
  one.click('Settle');
  act(() => {
    vi.advanceTimersByTime(600);
  });
  one.box(() => {
    one.seam.line.live('session', madeRow('c', { reportsTo: idOf('lead') }));
  });
  expect(text(one)).toContain('with its 3 Builders?');
  one.click('Settle with its 3 Builders');
  expect(asked(one)).toEqual([]);
  press(one, 'Settle with its 3 Builders');
  expect(asked(one)).toEqual(['a', 'b', 'c']);
});

test('a tap does not count if what happens to a Builder has just changed', () => {
  const one = start();
  one.click('Delete…');
  act(() => {
    vi.advanceTimersByTime(600);
  });
  one.box(() => {
    const state = madeState({ run: 'working' });
    one.seam.line.live('session', madeRow('b', { reportsTo: idOf('lead'), state }));
  });
  expect(text(one)).toContain('b: Its turn is stopped.');
  one.click('Delete with its 2 Builders');
  expect(asked(one)).toEqual([]);
  press(one, 'Delete with its 2 Builders');
  expect(asked(one)).toEqual(['a', 'b']);
});

test('what was refused is said in the question, which stays for the rest', async () => {
  const one = start();
  one.click('Settle');
  press(one, 'Settle with its 2 Builders');
  const { line } = one.seam;
  one.box(() => {
    line.live('session', settled('a'));
    line.answer(line.first('value.set'), { stamp: 5 });
    line.refuse(line.last('value.set'), 'not_allowed', 'Not now.');
  });
  await one.settled();
  expect(question(one)?.querySelector('output')?.textContent).toBe(
    'Settled: “a”. Not settled: “b”: Not now.',
  );
  expect(one.button('Settle with its Builder')).toBeDefined();
});

test('without a box in reach it says so, and does not keep the page', () => {
  const one = start();
  one.click('Settle');
  one.box(() => {
    one.seam.line.events.closed();
  });
  press(one, 'Settle with its 2 Builders');
  expect(text(one)).toContain('This is sent as soon as a box can be reached.');
  act(() => {
    question(one)?.dispatchEvent(new Event('cancel', { cancelable: true }));
  });
  expect(question(one)).toBeNull();
});
