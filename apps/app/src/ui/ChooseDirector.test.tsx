// @vitest-environment happy-dom
import type { SessionRow } from '@flux/protocol';
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { choosers } from '../../test/choosers.ts';
import { idOf, madeRow, noon } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';
import { underWhom } from '../new/under-whom.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const rows = (): SessionRow[] => [
  madeRow('boss'),
  madeRow('lead', { reportsTo: 'director' }),
  madeRow('plain', { active: noon - 5 }),
  madeRow('past', { place: { place: 'settled', turn: 'turn-1', at: noon } }),
];
const directs = (one: OpenPage, name: string | null, seq = 20): void => {
  one.box(() => {
    const value = name === null ? null : idOf(name);
    one.seam.line.entries(madeValue(seq, 'setting', { name: 'director', value }));
  });
};
const changes = ({ seam }: OpenPage): unknown[] =>
  seam.line.asked('value.set').map(({ params }) => params);
const press = (one: OpenPage, name: string): void => {
  act(() => {
    vi.advanceTimersByTime(600);
  });
  one.click(name);
};

test('while Leads wait for a Director the list says so, and one of the sessions can be chosen', () => {
  const one = openPage(rows());
  directs(one, 'boss');
  expect(one.page.textContent).not.toContain('for a Director');
  directs(one, null, 21);
  expect(one.page.textContent).toContain('1 Lead waits for a Director.');
  one.click('Choose one…');
  // Neither the Lead nor one that is settled.
  expect(choosers.names(one.page, 'Director')).toEqual(['Choose a session', 'boss', 'plain']);
  expect(one.button('Make it the Director').hasAttribute('disabled')).toBe(true);
  choosers.choose(one.page, 'Director', 'plain');
  press(one, 'Make it the Director');
  expect(changes(one)).toEqual([
    { kind: 'setting', body: { name: 'director', value: idOf('plain') }, stamp: 21 },
  ]);
  directs(one, 'plain', 22);
  expect(one.page.textContent).not.toContain('for a Director');
});

test('a new one can be opened as the Director', () => {
  const one = openPage(rows());
  one.click('Choose one…');
  one.click('Open a new one');
  expect(one.page.querySelector('dialog:not(.new-menu)')).toBeNull();
  expect(one.parts.fresh.under.now()).toBe(underWhom.asDirector);
  expect(one.parts.navigation.now()).toMatchObject({ session: undefined, isChat: true });
});

test('the details of the Director say why it stays, and lead to another one or to none', () => {
  const one = openPage(rows(), { open: idOf('boss'), isDetails: true, isRoomy: true });
  directs(one, 'boss');
  expect(one.page.textContent).toContain('The Director cannot be settled, snoozed or deleted.');
  expect(() => one.button('Settle')).toThrow('there is no button');
  one.click('Choose another…');
  expect(choosers.names(one.page, 'Director')).toEqual(['Choose a session', 'plain', 'Nobody']);
  choosers.choose(one.page, 'Director', 'plain');
  expect(choosers.dialog(one.page).textContent).toContain('“boss” becomes an ordinary session');
  choosers.choose(one.page, 'Director', 'Nobody');
  expect(choosers.dialog(one.page).textContent).toContain('wait for a new Director');
  press(one, 'Have no Director');
  expect(changes(one)).toEqual([
    { kind: 'setting', body: { name: 'director', value: null }, stamp: 20 },
  ]);
});

test('if another phone has chosen meanwhile, the question goes', () => {
  const one = openPage(rows());
  one.click('Choose one…');
  directs(one, 'plain');
  expect(one.page.querySelector('dialog:not(.new-menu)')).toBeNull();
  directs(one, null, 21);
  expect(one.page.querySelector('dialog:not(.new-menu)')).toBeNull();
});
