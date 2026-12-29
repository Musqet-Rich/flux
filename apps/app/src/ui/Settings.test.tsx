// @vitest-environment happy-dom
import { act } from 'react';
import { expect, test, vi } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { idOf, madeRow } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';

const has = ({ page }: OpenPage, selector: string): HTMLElement => {
  const found = page.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`there is no ${selector}`);
  return found;
};
const text = (one: OpenPage): string => has(one, 'dialog').textContent;
const chooser = (one: OpenPage, label: string): HTMLSelectElement => {
  const found = [...one.page.querySelectorAll('label')].find(({ textContent }) =>
    textContent.startsWith(label),
  );
  const select = found?.querySelector('select') ?? null;
  if (select === null) throw new Error(`there is no ${label}`);
  return select;
};
const choose = (one: OpenPage, label: string, value: string): void => {
  act(() => {
    const select = chooser(one, label);
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
};
const inForce = (select: HTMLSelectElement): string | undefined =>
  select.options.item(select.selectedIndex)?.textContent ?? undefined;
const lastSet = ({ seam }: OpenPage): unknown => seam.line.last('value.set').params;
const settle = 'Settle quiet sessions after';

test('the settings open from below the list, over the chat, and close again', () => {
  const one = openPage([madeRow('one')], { open: idOf('one') });
  one.click('Settings');
  expect(has(one, 'dialog').hasAttribute('open')).toBe(true);
  // With room for a menu there is a page beside it.
  expect(has(one, 'dialog [aria-current="page"]').textContent).toBe('Defaults');
  expect(document.activeElement?.textContent).toBe('Settings');
  one.click('Appearance');
  expect(has(one, 'dialog h3').textContent).toBe('Appearance');
  one.click('Close settings');
  expect(one.page.querySelector('dialog')).toBeNull();
  expect(one.parts.navigation.now().session).toBe(idOf('one'));
});

test('on a phone there is the menu and then the page, and the focus goes along', () => {
  const one = openPage([], { isPhone: true });
  one.click('Settings');
  expect(one.page.querySelector('dialog section')).toBeNull();
  one.click('Appearance');
  expect(one.page.querySelector('dialog nav')).toBeNull();
  expect(document.activeElement?.textContent).toBe('Appearance');
  act(() => {
    has(one, 'dialog [aria-label="Back"]').click();
  });
  expect(document.activeElement?.textContent).toBe('Appearance');
  expect(document.activeElement?.tagName).toBe('BUTTON');
});

test('Escape closes them, and after a reload the focus goes to the way in', () => {
  const one = openPage([], { settings: { page: 'appearance' } });
  const escape = new Event('cancel', { cancelable: true });
  act(() => {
    has(one, 'dialog').dispatchEvent(escape);
  });
  expect(one.page.querySelector('dialog')).toBeNull();
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Settings');
});

test('nothing behind them can be reached, and one that the browser closes is closed', () => {
  const opened = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
  const one = openPage([], { settings: { page: 'appearance' } });
  expect(opened).toHaveBeenCalledOnce();
  act(() => {
    has(one, 'dialog').dispatchEvent(new Event('close'));
  });
  expect(one.parts.navigation.now().settings).toBeUndefined();
  opened.mockRestore();
});

test('an address of a later version is the menu on a phone, and the first page elsewhere', () => {
  const settings = { page: 'from-later' };
  expect(openPage([], { settings, isPhone: true }).page.querySelector('dialog nav')).not.toBeNull();
  expect(has(openPage([], { settings }), 'dialog h3').textContent).toBe('Defaults');
});

test('a default says which it is, is saved at once, and says so', async () => {
  const one = openPage([], { settings: { page: 'defaults' } });
  expect(inForce(chooser(one, settle))).toBe('3 days (default)');
  expect(inForce(chooser(one, 'Keep tool details'))).toBe('90 days (default)');
  choose(one, settle, 'off');
  expect(lastSet(one)).toMatchObject({ body: { name: 'settle-after', value: 'off' }, stamp: null });
  expect(text(one)).toContain('Saving.');
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('value.set'), { stamp: 5 });
  });
  await one.settled();
  expect(inForce(chooser(one, settle))).toBe('Never');
  expect(text(one)).toContain('Saved.');
});

test('what another device changes is shown, also a number that is not offered', () => {
  const one = openPage([], { settings: { page: 'defaults' } });
  one.box(() => {
    one.seam.line.entries(madeValue(3, 'setting', { name: 'settle-after', value: 12 }));
  });
  expect(inForce(chooser(one, settle))).toBe('12 days');
});

test('without a box a change waits and says so, and a refused one says why', async () => {
  const one = openPage([], { settings: { page: 'defaults' } });
  one.box(() => {
    one.seam.line.events.closed();
  });
  choose(one, settle, '7');
  expect(text(one)).toContain('saved as soon as a box can be reached. Keep this page open');
  one.box(() => {
    one.parts.connection.tryNow();
    one.seam.line.hello();
  });
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('value.set'), 'newer');
  });
  await one.settled();
  expect(inForce(chooser(one, settle))).toBe('3 days (default)');
  expect(text(one)).toContain('Not saved: it was changed somewhere else just now.');
});

test('before a box has said what is in force, there is nothing to change', () => {
  const one = openPage([], { settings: { page: 'defaults' }, leaves: 'values.list' });
  expect(chooser(one, settle).disabled).toBe(true);
  expect(text(one)).toContain('You can change this once a box has been reached.');
});

test('light or dark is shown at once and keeps the colours of the theme', () => {
  const one = openPage([], { settings: { page: 'appearance' } });
  const colours = { light: { bg: '#fff' }, dark: {} };
  one.box(() => {
    one.seam.line.entries(
      madeValue(3, 'setting', { name: 'theme', value: { mode: 'light', colours } }),
    );
  });
  expect(one.button('Light').getAttribute('aria-pressed')).toBe('true');
  one.click('Dark');
  expect(one.button('Dark').getAttribute('aria-pressed')).toBe('true');
  expect(lastSet(one)).toMatchObject({
    body: { name: 'theme', value: { mode: 'dark', colours } },
    stamp: 3,
  });
});

test('the size of the text needs no box, and stops at its ends', () => {
  const one = openPage([], { settings: { page: 'appearance' } });
  expect(text(one)).toContain('15 (default)');
  for (let step = 0; step < 4; step += 1) one.click('Larger text');
  expect(one.parts.look.size.now()).toBe(19);
  expect(one.button('Larger text').getAttribute('aria-disabled')).toBe('true');
  expect(one.button('Smaller text').getAttribute('aria-disabled')).toBe('false');
  expect(one.seam.line.asked('value.set')).toHaveLength(0);
});
