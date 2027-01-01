// @vitest-environment happy-dom
import type { SessionRow } from '@flux/protocol';
import { act } from 'react';
import { expect, test } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { idOf, madeRow } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';

const label = 'Open Leads, and Builders per Lead';
const team: SessionRow[] = [
  madeRow('boss'),
  madeRow('lead', { reportsTo: 'director' }),
  madeRow('a', { reportsTo: idOf('lead') }),
  madeRow('b', { reportsTo: idOf('lead') }),
];
const start = (rows = team): OpenPage => openPage([...rows], { settings: { page: 'defaults' } });
const field = ({ page }: OpenPage): HTMLInputElement => {
  const found = [...page.querySelectorAll('label')].find((one) => one.textContent === label);
  const input = page.querySelector<HTMLInputElement>(`[id="${found?.htmlFor ?? ''}"]`);
  if (input === null) throw new Error('there is no field');
  return input;
};
const save = (one: OpenPage, text: string): void => {
  const input = field(one);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => {
    input.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
};
const sent = ({ seam }: OpenPage): unknown[] =>
  seam.line.asked('value.set').map(({ params }) => (params as { body: unknown }).body);
const text = ({ page }: OpenPage): string =>
  page.querySelector('dialog:not(.new-menu)')?.textContent ?? '';

test('it is there only while there is a Director or a Lead', () => {
  expect(text(start([madeRow('plain')]))).not.toContain(label);
  expect(text(start())).toContain(label);
  const one = start([madeRow('boss')]);
  one.box(() => {
    one.seam.line.entries(madeValue(1, 'setting', { name: 'director', value: idOf('boss') }));
  });
  expect(text(one)).toContain(label);
});

test('a whole number from 1 is saved, and nothing else', async () => {
  const one = start();
  expect(field(one).value).toBe('8');
  save(one, '0');
  save(one, '2.5');
  save(one, 'many');
  expect(sent(one)).toEqual([]);
  expect(text(one)).toContain('This has to be a whole number from 1.');
  save(one, '12');
  expect(sent(one)).toEqual([{ name: 'team-limit', value: 12 }]);
  expect(text(one)).toContain('Saving.');
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('value.set'), { stamp: 5 });
  });
  await one.settled();
  expect(field(one).value).toBe('12');
  expect(text(one)).toContain('Saved.');
});

test('below what is open it is allowed, and says that none is closed', () => {
  const one = start();
  expect(text(one)).not.toContain('Open now');
  save(one, '1');
  expect(sent(one)).toEqual([{ name: 'team-limit', value: 1 }]);
  expect(text(one)).toContain(
    'Open now: 2 Builders of “lead”. None is closed; the next one waits until there is room.',
  );
});

test('one that was changed elsewhere is not saved over, and what it is now is shown', async () => {
  const one = start();
  save(one, '3');
  one.box(() => {
    one.seam.line.entries(madeValue(9, 'setting', { name: 'team-limit', value: 5 }));
    one.seam.line.refuse(one.seam.line.last('value.set'), 'newer');
  });
  await one.settled();
  expect(field(one).value).toBe('5');
  expect(text(one)).toContain('Not saved: it was changed somewhere else just now.');
});
