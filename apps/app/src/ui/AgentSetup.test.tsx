// @vitest-environment happy-dom
import { act } from 'react';
import { expect, test } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { madeValue } from '../../test/made-value.ts';

const inForce = (seq: number, value: string | null): string =>
  madeValue(seq, 'setting', { name: 'instructions', value });

const open = (...entries: string[]): OpenPage => {
  const one = openPage([], { settings: { page: 'agent-setup' } });
  one.box(() => {
    one.seam.line.entries(...entries);
  });
  return one;
};
const comes = (one: OpenPage, entry: string): void => {
  one.box(() => {
    one.seam.line.entries(entry);
  });
};

const field = ({ page }: OpenPage): HTMLTextAreaElement => {
  const found = page.querySelector<HTMLTextAreaElement>('dialog:not(.new-menu) textarea');
  if (found === null) throw new Error('there is no field');
  return found;
};
// As a browser does it: past what React puts on the field itself.
const type = (one: OpenPage, text: string): void => {
  const value = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  act(() => {
    value?.set?.call(field(one), text);
    field(one).dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const text = ({ page }: OpenPage): string | undefined =>
  page.querySelector('dialog:not(.new-menu)')?.textContent;
const theirs = ({ page }: OpenPage): HTMLElement | null => page.querySelector('.theirs');
const asked = ({ seam }: OpenPage): unknown[] =>
  seam.line.asked('value.set').map(({ params }) => params);
const isOff = (one: OpenPage, name: string): boolean => one.button(name).hasAttribute('disabled');

test('the text is saved over the one that was seen, and says when it applies', async () => {
  const one = open(inForce(4, 'Be brief'));
  expect(field(one).value).toBe('Be brief');
  expect(isOff(one, 'Save')).toBe(true);
  expect(text(one)).toContain('Applies from the next turn');
  type(one, 'Be kind');
  expect(text(one)).toContain('Not saved yet.');
  one.click('Save');
  expect(asked(one)).toMatchObject([
    { body: { name: 'instructions', value: 'Be kind' }, stamp: 4 },
  ]);
  expect(text(one)).toContain('Saving.');
  type(one, 'Be kinder');
  // If the first is refused, there has to be something to go back to.
  expect(one.page.textContent).not.toContain('Discard changes');
  type(one, 'Be kind');
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('value.set'), { stamp: 5 });
  });
  await one.settled();
  expect(field(one).value).toBe('Be kind');
  expect(text(one)).toContain('Saved.');
  type(one, '  ');
  one.click('Save');
  expect(asked(one).at(-1)).toMatchObject({ body: { value: null }, stamp: 5 });
});

test('one that loses to another page is told, with its text kept', async () => {
  const one = open(inForce(4, 'Old'));
  type(one, 'Mine');
  one.click('Save');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('value.set'), 'newer');
  });
  await one.settled();
  expect(text(one)).toContain('changed somewhere else just now. Your text is still here.');
  comes(one, inForce(9, 'Theirs'));
  expect(theirs(one)?.querySelector('pre')?.textContent).toBe('Theirs');
  expect(field(one).value).toBe('Mine');
  one.click('Save mine');
  expect(theirs(one)).toBeNull();
  expect(asked(one).at(-1)).toMatchObject({ body: { value: 'Mine' }, stamp: 9 });
});

test('once the other text is taken, nothing says that the own one is still here', async () => {
  const one = open(inForce(4, 'Old'));
  type(one, 'Mine');
  one.click('Save');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('value.set'), 'newer');
  });
  await one.settled();
  comes(one, inForce(9, 'Theirs'));
  one.click('Use this one');
  expect(field(one).value).toBe('Theirs');
  expect(text(one)).not.toContain('still here');
});

test('one that was saved first is told when a later one replaces it', async () => {
  const one = open();
  type(one, 'Mine');
  one.click('Save');
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('value.set'), { stamp: 5 });
  });
  await one.settled();
  comes(one, inForce(9, null));
  expect(theirs(one)?.textContent).toContain('No instructions.');
  expect(text(one)).toContain('Yours is still here, but agents do not get it.');
  one.click('Use this one');
  expect(field(one).value).toBe('');
  expect(document.activeElement).toBe(field(one));
});

test('what is written outlives the window, and can be given up', () => {
  const one = open(inForce(4, 'Old'));
  type(one, 'Mine');
  one.click('Close settings');
  one.click('Settings');
  one.click('Agent setup');
  expect(field(one).value).toBe('Mine');
  one.click('Discard changes');
  expect(field(one).value).toBe('Old');
  expect(asked(one)).toEqual([]);
});

test('a text of someone else is shown letter for letter, without links', () => {
  const one = open(inForce(4, 'Old'));
  type(one, 'Mine');
  const foreign = '# Title <img src=x> [here](https://example.com) https://example.com';
  comes(one, inForce(9, foreign));
  expect(theirs(one)?.querySelector('pre')?.innerHTML).toBe(
    foreign.replace('<img src=x>', '&lt;img src=x&gt;'),
  );
  expect(theirs(one)?.querySelector('a, img, h1')).toBeNull();
});

test('a text that is too long cannot be saved, and says by how much', () => {
  const one = open();
  type(one, 'x'.repeat(65_537));
  expect(text(one)).toContain('Characters to take out: 1.');
  expect(isOff(one, 'Save')).toBe(true);
});

test('before a box has said what is in force there is nothing to write', () => {
  const one = openPage([], { settings: { page: 'agent-setup' }, leaves: 'values.list' });
  expect(field(one).disabled).toBe(true);
  expect(text(one)).toContain('You can change this once a box has been reached.');
});
