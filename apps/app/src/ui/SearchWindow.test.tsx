// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { box, made } from '../../test/hand-line.ts';
import { idOf, madeRow, noon } from '../../test/made-row.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const sessions = [madeRow('one', { title: 'Relay work' }), madeRow('Other')];
const log = `${box}.run1`;

const field = ({ page }: OpenPage): HTMLInputElement => {
  const found = page.querySelector<HTMLInputElement>('dialog:not(.new-menu) input');
  if (found === null) throw new Error('the search is not open');
  return found;
};
const type = async (one: OpenPage, text: string): Promise<void> => {
  const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  await act(async () => {
    value?.set?.call(field(one), text);
    field(one).dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(500);
  });
};
const press = (key: string, more: KeyboardEventInit = {}): void => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more });
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(event);
  });
};
const says = ({ page }: OpenPage): string | undefined =>
  page.querySelector('dialog:not(.new-menu) > output')?.textContent;
const finds = async (one: OpenPage, hits: object[]): Promise<void> => {
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('search'), { hits });
  });
  await one.settled();
};

test('its key opens it and closes it', () => {
  const one = openPage(sessions);
  press('k', { ctrlKey: true });
  expect(one.page.querySelector('dialog:not(.new-menu)')?.textContent).toContain('Relay work');
  // A browser puts the focus there by itself.
  field(one).focus();
  press('k', { ctrlKey: true });
  expect(one.page.querySelector('dialog:not(.new-menu)')).toBeNull();
  expect(document.activeElement).toBe(one.button('Search'));
});

test('it does not open over the settings', () => {
  const one = openPage(sessions, { settings: { page: 'boxes' } });
  press('k', { ctrlKey: true });
  expect(one.parts.navigation.now().isSearch).toBeUndefined();
});

test('sessions are there at once, and Enter opens the first', async () => {
  const one = openPage(sessions);
  one.click('Search');
  await type(one, 'rel');
  expect(one.page.querySelector('dialog:not(.new-menu) mark')?.textContent).toBe('Rel');
  expect(says(one)).toBe('Searching messages.');
  field(one).focus();
  press('Enter');
  expect(one.page.querySelector('dialog:not(.new-menu)')).toBeNull();
  expect(one.parts.navigation.now()).toMatchObject({ session: idOf('one'), isChat: true });
});

test('the arrow keys go through what was found and round, and a letter goes on in the field', async () => {
  const one = openPage(sessions);
  one.click('Search');
  field(one).focus();
  press('ArrowDown');
  expect(document.activeElement?.className).toBe('res enters');
  press('ArrowUp');
  expect(document.activeElement).toBe(field(one));
  press('ArrowUp');
  expect(document.activeElement?.textContent).toContain('Help');
  press('ArrowDown');
  press('ArrowDown');
  press('x');
  expect(document.activeElement).toBe(field(one));
  await type(one, 'zzz');
  await finds(one, []);
  expect(says(one)).toBe('Nothing found.');
});

test('a page of the settings opens in the place of the search', async () => {
  const one = openPage(sessions);
  one.click('Search');
  await type(one, 'appear');
  one.click('Appearance');
  expect(one.parts.navigation.now()).toMatchObject({ settings: { page: 'appearance' } });
  expect(one.page.querySelector('dialog.search')).toBeNull();
});

test('a page of the settings has its own icon, as in their menu', async () => {
  const one = openPage(sessions);
  press('k', { ctrlKey: true });
  await type(one, 'de');
  const icons = [...one.page.querySelectorAll('section[aria-label="Settings"] .res')].map((row) => [
    row.textContent,
    row.querySelector('.icon')?.classList[1],
  ]);
  expect(icons).toEqual([
    ['Defaults', 'icon-sliders'],
    ['Devices', 'icon-phone'],
  ]);
});

test('a message opens its session there, however far back it is, with the focus on it', async () => {
  const one = openPage(sessions);
  one.click('Search');
  await type(one, 'five');
  await finds(one, [
    {
      session: idOf('Other'),
      place: { log, seq: 5 },
      text: 'piece 5',
      by: 'agent',
      title: 'Other',
    },
  ]);
  act(() => {
    one.page.querySelector<HTMLElement>('dialog:not(.new-menu) .res')?.click();
  });
  const about = { session: idOf('Other') };
  one.box(() => {
    one.seam.line.page([made({ seq: 60, ...about })], 60, true);
  });
  expect(one.page.textContent).toContain('Loading back to that message.');
  one.box(() => {
    one.seam.line.page([made({ seq: 5, ...about })], 60);
  });
  expect(one.page.textContent).not.toContain('Loading back');
  expect(document.activeElement?.className).toContain('found-item');
  expect(document.activeElement?.textContent).toContain('piece 5');
});

test('a second search that leads to the same message goes there again', () => {
  const one = openPage(sessions, { open: idOf('Other') });
  one.box(() => {
    one.seam.line.page([made({ seq: 5, session: idOf('Other') })], 60);
  });
  const shown = vi.spyOn(Element.prototype, 'scrollIntoView');
  one.box(() => {
    one.parts.sought.to({ log, seq: 5 });
  });
  expect(shown).toHaveBeenCalledTimes(1);
  // The operator scrolled away meanwhile.
  one.box(() => {
    one.parts.sought.to({ log, seq: 5 });
  });
  expect(shown).toHaveBeenCalledTimes(2);
  shown.mockRestore();
});

test('one who began to write while a message was looked for is left alone when it is there', () => {
  const one = openPage(sessions, { open: idOf('Other') });
  const about = { session: idOf('Other') };
  one.box(() => {
    one.seam.line.page([made({ seq: 60, ...about })], 60, true);
  });
  one.box(() => {
    one.parts.sought.to({ log, seq: 5 });
  });
  const shown = vi.spyOn(Element.prototype, 'scrollIntoView');
  const writing = one.page.querySelector('textarea');
  writing?.focus();
  act(() => {
    writing?.dispatchEvent(new Event('input', { bubbles: true }));
  });
  one.box(() => {
    one.seam.line.page([made({ seq: 5, ...about })], 60);
  });
  expect(one.page.querySelector('.found-item')?.textContent).toContain('piece 5');
  expect(document.activeElement).toBe(writing);
  expect(writing).not.toBeNull();
  expect(shown).not.toHaveBeenCalled();
  shown.mockRestore();
});

test('a message that is gone is said to be, until that is read', () => {
  const one = openPage(sessions, { open: idOf('Other') });
  one.box(() => {
    one.seam.line.page([made({ seq: 60, session: idOf('Other') })], 60);
  });
  one.box(() => {
    one.parts.sought.to({ log, seq: 5 });
  });
  expect(one.page.textContent).toContain('not in this chat any more');
  one.click('OK');
  expect(one.page.textContent).not.toContain('not in this chat any more');
});

test('a session that was settled long ago opens from the search, and is in no list', async () => {
  const one = openPage(sessions);
  one.click('Search');
  await type(one, 'ancient');
  const old = idOf('old');
  const hit = { session: old, text: 'Ancient', by: 'title', title: 'Ancient' };
  await finds(one, [{ ...hit, place: { log, seq: 1 } }]);
  field(one).focus();
  press('Enter');
  const row = madeRow('old', { title: 'Ancient', unlisted: true });
  one.box(() => {
    one.seam.line.page([made({ seq: 1, session: old })], 60);
    one.seam.line.live('session', row);
  });
  expect(one.page.querySelector('main')?.textContent).toContain('Ancient');
  expect(one.page.querySelector('nav, aside')?.textContent).not.toContain('Ancient');
});
