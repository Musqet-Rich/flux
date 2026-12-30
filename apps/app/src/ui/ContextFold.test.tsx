// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { detailsPage } from '../../test/details-page.ts';
import type { DetailsPage } from '../../test/details-page.ts';
import { result } from '../../test/hand-line.ts';
import { idOf } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const at = {
  context: 84_000,
  compactAt: { setting: 200_000, at: 200_000, why: 'setting' },
} as const;
const count = ({ seam }: DetailsPage): number => seam.line.asked('command.send').length;
const press = (one: DetailsPage, name: string): void => {
  const all = [...(one.details()?.querySelectorAll('button') ?? [])];
  const found = all.find(({ textContent }) => textContent.startsWith(name));
  if (found === undefined) throw new Error(`the details have no button ${name}`);
  act(() => {
    found.click();
  });
};
const open = (state: Parameters<typeof detailsPage>[0] = {}): DetailsPage => {
  const one = detailsPage({ ...at, ...state });
  press(one, 'Context');
  return one;
};
const write = ({ page }: DetailsPage, text: string): void => {
  const field = page.querySelector<HTMLInputElement>('form.keep input');
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, text);
    field?.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

test('the size and the point in force can be seen without opening anything', () => {
  const one = detailsPage(at);
  expect(one.text()).toContain('84,000 of 200,000 tokens');
  expect(one.text()).not.toContain('Compact now');
});

test('another setting shows at once, before its box has said more', () => {
  const one = open();
  one.box(() => {
    one.seam.line.entries(madeValue(9, 'setting', { name: 'compact-at', value: 100_000 }));
  });
  expect(one.text()).toContain('100,000 tokens, as in the settings.');
});

test('"Compact now" is sent once, and its words go along', () => {
  const one = open();
  write(one, '  the open questions ');
  one.click('Compact now');
  one.click('Compact now');
  expect(count(one)).toBe(1);
  expect(one.sent()).toMatchObject({
    name: 'session.compact',
    to: idOf('one'),
    args: { wanted: true, keep: 'the open questions' },
  });
  expect(one.text()).toContain('Being sent.');
});

test('without words there are none in what is sent', () => {
  const one = open();
  one.click('Compact now');
  expect(one.sent().args).toEqual({ wanted: true });
});

test('one that waits for the turn says so with what to keep, and can be taken back', () => {
  const one = open({ run: 'working', doing: 'turn', afterTurn: { compact: { keep: 'the plan' } } });
  expect(one.text()).toContain('It is compacted once this turn is over. To keep: the plan');
  expect(() => one.button('Compact now')).toThrow('no button');
  press(one, 'Do not compact');
  expect(one.sent()).toMatchObject({ name: 'session.compact', args: { wanted: false } });
  press(one, 'Do not compact');
  expect(count(one)).toBe(1);
});

test('while it is compacted there is nothing to ask for', () => {
  const one = open({ run: 'working', doing: 'compact' });
  expect(one.text()).toContain('It is being compacted.');
  expect(() => one.button('Compact now')).toThrow('no button');
});

test('an agent that has read nothing has nothing to compact', () => {
  const one = open({ turn: null });
  one.click('Compact now');
  expect(count(one)).toBe(0);
  expect(one.text()).toContain('There is nothing to compact yet.');
});

test('a clear asks one question first, and "Go back" sends nothing', () => {
  const one = open();
  one.click('Clear the context');
  expect(one.text()).toContain('knows nothing of this chat any more');
  one.click('Go back');
  expect(count(one)).toBe(0);
  one.click('Clear the context');
  vi.advanceTimersByTime(500);
  one.click('Yes, clear it');
  expect(one.sent()).toMatchObject({ name: 'session.clear', to: idOf('one'), args: {} });
  one.click('Clear the context');
  expect(() => one.button('Yes, clear it')).toThrow('no button');
  expect(count(one)).toBe(1);
});

test('a clear that its box refused says why', () => {
  const one = open();
  one.click('Clear the context');
  vi.advanceTimersByTime(500);
  one.click('Yes, clear it');
  const { id } = one.sent();
  one.box(() => {
    one.seam.line.entries(result(50, { id, state: 'failed', code: 'not_possible' }));
  });
  expect(one.text()).toContain('The context was not cleared');
});

test('with something at work the question says why not, and has no yes', () => {
  const one = open({ run: 'working', doing: 'turn' });
  one.click('Clear the context');
  expect(one.text()).toContain('cannot be cleared while something of this session runs');
  expect(() => one.button('Yes, clear it')).toThrow('no button');
});

test('with nothing read there is nothing to clear, and the question says so', () => {
  const one = open({ turn: null });
  one.click('Clear the context');
  expect(one.text()).toContain('There is nothing to clear');
  expect(() => one.button('Yes, clear it')).toThrow('no button');
});

test('a turn that ends under a finger does not make "Go back" a yes', () => {
  const one = open({ run: 'working', doing: 'turn' });
  one.click('Clear the context');
  vi.advanceTimersByTime(500);
  one.goesOn({ ...at, run: 'finished', doing: 'none' });
  one.click('Yes, clear it');
  expect(count(one)).toBe(0);
  vi.advanceTimersByTime(500);
  one.click('Yes, clear it');
  expect(one.sent()).toMatchObject({ name: 'session.clear' });
});

test('what it must not forget is there again if its box refuses, and not after it worked', () => {
  const one = open();
  const words = (): string | undefined =>
    one.page.querySelector<HTMLInputElement>('form.keep input')?.value;
  const ends = (seq: number, state: string, code: string | null = null): void => {
    const { id } = one.sent();
    one.box(() => {
      one.seam.line.entries(result(seq, { id, state, code }));
    });
  };
  write(one, 'the open questions');
  one.click('Compact now');
  expect(words()).toBe('');
  ends(50, 'failed', 'interrupted');
  expect(one.text()).toContain('The context was not compacted');
  expect(words()).toBe('the open questions');
  press(one, 'Context');
  press(one, 'Context');
  expect(words()).toBe('the open questions');
  one.click('Compact now');
  expect(one.sent().args).toEqual({ wanted: true, keep: 'the open questions' });
  ends(51, 'done');
  expect(words()).toBe('');
});

test('words typed while it is refused stay', () => {
  const one = open();
  write(one, 'the open questions');
  one.click('Compact now');
  write(one, 'the plan');
  const { id } = one.sent();
  one.box(() => {
    one.seam.line.entries(result(50, { id, state: 'refused', code: 'not_possible' }));
  });
  expect(one.page.querySelector<HTMLInputElement>('form.keep input')?.value).toBe('the plan');
});
