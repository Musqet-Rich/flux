// @vitest-environment happy-dom
import type { SessionRow } from '@flux/protocol';
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const asking = { state: madeState({ run: 'needs_you', why: 'question' }) };
const rows: readonly SessionRow[] = [
  madeRow('boss'),
  madeRow('lead', { reportsTo: 'director', ...asking }),
  madeRow('builder', { reportsTo: idOf('lead'), ...asking, reportNeeds: 'operator' }),
  madeRow('busy', { reportsTo: idOf('lead'), state: madeState({ run: 'working' }) }),
  madeRow('alone'),
];
const start = (open?: string): OpenPage => {
  const one = openPage([...rows], { open: open === undefined ? undefined : idOf(open) });
  one.box(() => {
    one.seam.line.entries(madeValue(1, 'setting', { name: 'director', value: idOf('boss') }));
  });
  return one;
};
const fold = ({ page }: OpenPage): HTMLElement | null => page.querySelector('.team');
const isOpen = (one: OpenPage): boolean => fold(one)?.getAttribute('aria-expanded') === 'true';
const shown = ({ page }: OpenPage): (string | undefined)[] =>
  [...page.querySelectorAll('nav .row b')].map(({ textContent }) => textContent);
const goTo = (one: OpenPage, name: string): void => {
  act(() => {
    one.parts.navigation.open(idOf(name));
  });
};
const press = (one: OpenPage): void => {
  act(() => {
    fold(one)?.click();
  });
};

test('one row says how many there are, who works, and who needs you and not their manager', () => {
  const one = start();
  expect(fold(one)?.textContent).toBe('Team of 3, 1 working, 1 needs you');
  expect(fold(one)?.querySelector('.bad')?.textContent).toBe('1 needs you');
  expect(shown(one)).not.toContain('lead');
  press(one);
  expect(one.page.querySelectorAll('.team')).toHaveLength(1);
  expect(shown(one).filter((title) => title === 'builder')).toHaveLength(1);
  expect(shown(one)).toEqual(expect.arrayContaining(['boss', 'lead', 'builder', 'busy', 'alone']));
});

test('only the one that needs you stands out in it', () => {
  const one = start();
  press(one);
  const looks = [...one.page.querySelectorAll('.kids .row')].map((row) => [
    row.querySelector('b')?.textContent,
    row.classList.contains('dim'),
    row.querySelector('.dot')?.className,
    row.querySelector('.s')?.textContent,
  ]);
  expect(looks).toEqual([
    ['lead', true, 'dot off', 'Has a question for its manager'],
    ['builder', false, 'dot hot', 'Has a question for you'],
    ['busy', true, 'dot run', 'Working'],
  ]);
});

test('it stays as the operator has it, and this device keeps that', () => {
  const one = start();
  press(one);
  goTo(one, 'alone');
  expect(isOpen(one)).toBe(true);
  expect([...one.parts.teams.now()]).toEqual([idOf('boss')]);
  press(one);
  expect(isOpen(one)).toBe(false);
  expect([...one.parts.teams.now()]).toEqual([]);
});

test('whenever one of them is opened it unfolds, and can be folded all the same', () => {
  const one = start('builder');
  expect(isOpen(one)).toBe(true);
  press(one);
  expect(isOpen(one)).toBe(false);
  goTo(one, 'busy');
  expect(isOpen(one)).toBe(true);
  press(one);
  goTo(one, 'alone');
  expect(isOpen(one)).toBe(false);
  goTo(one, 'busy');
  expect(isOpen(one)).toBe(true);
});
