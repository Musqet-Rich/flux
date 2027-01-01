// @vitest-environment happy-dom
import { act } from 'react';
import { expect, test, vi } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { choosers } from '../../test/choosers.ts';
import { idOf, madeRow } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';

const has = ({ page }: OpenPage, selector: string): HTMLElement => {
  const found = page.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`there is no ${selector}`);
  return found;
};
const text = (one: OpenPage): string => has(one, 'dialog:not(.new-menu)').textContent;
const lastSet = ({ seam }: OpenPage): unknown => seam.line.last('value.set').params;
const settle = 'Settle quiet sessions after';

test('the settings open from below the list, over the chat, and close again', () => {
  const one = openPage([madeRow('one')], { open: idOf('one') });
  one.click('Settings');
  expect(has(one, 'dialog:not(.new-menu)').hasAttribute('open')).toBe(true);
  // With room for a menu there is a page beside it.
  expect(has(one, 'dialog:not(.new-menu) [aria-current="page"]').textContent).toBe('Boxes');
  expect(document.activeElement?.textContent).toBe('Settings');
  one.click('Appearance');
  expect(has(one, 'dialog:not(.new-menu) h3').textContent).toBe('Appearance');
  one.click('Close settings');
  expect(one.page.querySelector('dialog:not(.new-menu)')).toBeNull();
  expect(one.parts.navigation.now().session).toBe(idOf('one'));
});

test('on a phone there is the menu and then the page, and the focus goes along', () => {
  const one = openPage([], { isPhone: true });
  one.click('Settings');
  expect(one.page.querySelector('dialog:not(.new-menu) section')).toBeNull();
  one.click('Appearance');
  expect(one.page.querySelector('dialog:not(.new-menu) nav')).toBeNull();
  expect(document.activeElement?.textContent).toBe('Appearance');
  act(() => {
    has(one, 'dialog:not(.new-menu) [aria-label="Back"]').click();
  });
  expect(document.activeElement?.textContent).toBe('Appearance');
  expect(document.activeElement?.tagName).toBe('BUTTON');
});

test('the help names each key that the app has a use for', () => {
  const one = openPage([], { settings: { page: 'help' } });
  const keys = [...one.page.querySelectorAll('dl.keys dt')].map(({ textContent }) => textContent);
  expect(keys).toEqual([
    'Enter',
    'Ctrl or Cmd, and Enter',
    'Shift and Enter',
    'Ctrl or Cmd, and K',
    'Alt, and arrow up or down',
    'Esc',
  ]);
});

test('Escape closes them, and after a reload the focus goes to the way in', () => {
  const one = openPage([], { settings: { page: 'appearance' } });
  const escape = new Event('cancel', { cancelable: true });
  act(() => {
    has(one, 'dialog:not(.new-menu)').dispatchEvent(escape);
  });
  expect(one.page.querySelector('dialog:not(.new-menu)')).toBeNull();
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Settings');
});

test('nothing behind them can be reached, and one that the browser closes is closed', () => {
  const opened = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
  const one = openPage([], { settings: { page: 'appearance' } });
  expect(opened).toHaveBeenCalledOnce();
  act(() => {
    has(one, 'dialog:not(.new-menu)').dispatchEvent(new Event('close'));
  });
  expect(one.parts.navigation.now().settings).toBeUndefined();
  opened.mockRestore();
});

test('an address of a later version is the menu on a phone, and the first page elsewhere', () => {
  const settings = { page: 'from-later' };
  expect(
    openPage([], { settings, isPhone: true }).page.querySelector('dialog:not(.new-menu) nav'),
  ).not.toBeNull();
  expect(has(openPage([], { settings }), 'dialog:not(.new-menu) h3').textContent).toBe('Boxes');
});

test('a default says which it is, is saved at once, and says so', async () => {
  const one = openPage([], { settings: { page: 'defaults' } });
  expect(choosers.now(one.page, settle)).toBe('3 days (default)');
  expect(choosers.now(one.page, 'Keep tool details')).toBe('90 days (default)');
  choosers.choose(one.page, settle, 'Never');
  expect(lastSet(one)).toMatchObject({ body: { name: 'settle-after', value: 'off' }, stamp: null });
  expect(text(one)).toContain('Saving.');
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('value.set'), { stamp: 5 });
  });
  await one.settled();
  expect(choosers.now(one.page, settle)).toBe('Never');
  expect(text(one)).toContain('Saved.');
});

test('"Compact at" says when it applies, and is saved as a number of tokens', () => {
  const one = openPage([], { settings: { page: 'defaults' } });
  expect(choosers.now(one.page, 'Compact at')).toBe('200,000 tokens (default)');
  expect(text(one)).toContain('Applies from the next turn.');
  choosers.choose(one.page, 'Compact at', '150,000 tokens');
  expect(lastSet(one)).toMatchObject({ body: { name: 'compact-at', value: 150_000 } });
});

test('what comes after a long time away can be chosen', () => {
  const one = openPage([], { settings: { page: 'defaults' } });
  const away = 'After a long time away';
  expect(choosers.now(one.page, away)).toBe('Ask after 24 hours (default)');
  choosers.choose(one.page, away, 'Always carry on');
  expect(lastSet(one)).toMatchObject({ body: { name: 'away', value: 'carry-on' } });
});

test('what another device changes is shown, also a number that is not offered', () => {
  const one = openPage([], { settings: { page: 'defaults' } });
  one.box(() => {
    one.seam.line.entries(madeValue(3, 'setting', { name: 'settle-after', value: 12 }));
  });
  expect(choosers.now(one.page, settle)).toBe('12 days');
});

test('without a box a change waits and says so, and a refused one says why', async () => {
  const one = openPage([], { settings: { page: 'defaults' } });
  one.box(() => {
    one.seam.line.events.closed();
  });
  choosers.choose(one.page, settle, '7 days');
  expect(text(one)).toContain('saved as soon as a box can be reached. Keep this page open');
  one.box(() => {
    one.parts.connection.tryNow();
    one.seam.line.hello();
  });
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('value.set'), 'newer');
  });
  await one.settled();
  expect(choosers.now(one.page, settle)).toBe('3 days (default)');
  expect(text(one)).toContain('Not saved: it was changed somewhere else just now.');
});

test('before a box has said what is in force, there is nothing to change', () => {
  const one = openPage([], { settings: { page: 'defaults' }, leaves: 'values.list' });
  expect(choosers.of(one.page, settle).disabled).toBe(true);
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

test('what a normal send does can be chosen', () => {
  const one = openPage([madeRow('one')], {
    open: idOf('one'),
    settings: { page: 'defaults' },
  });
  choosers.choose(one.page, 'What a normal send does', 'Queue');
  expect(lastSet(one)).toMatchObject({ body: { name: 'send', value: 'queue' } });
  expect(choosers.now(one.page, 'What a normal send does')).toBe('Queue');
  expect(text(one)).toContain('A message already sent stays as it was.');
});

test('removing merged worktrees is on, says what goes with them, and can be turned off', () => {
  const one = openPage([], { settings: { page: 'defaults' } });
  const [tick] = one.page.querySelectorAll<HTMLInputElement>(
    'dialog:not(.new-menu) input[type="checkbox"]',
  );
  expect(tick?.closest('label')?.textContent).toBe('Remove merged worktrees');
  expect(tick?.checked).toBe(true);
  expect(text(one)).toContain('Ignored files in it, such as .env, are deleted too.');
  act(() => {
    tick?.click();
  });
  expect(tick?.checked).toBe(false);
  const name = 'remove-merged-worktrees';
  expect(lastSet(one)).toMatchObject({ body: { name, value: false } });
});

test('"Saved." is gone when the settings are opened again, and the value stays', async () => {
  const one = openPage([], { settings: { page: 'defaults' } });
  choosers.choose(one.page, settle, 'Never');
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('value.set'), { stamp: 5 });
  });
  await one.settled();
  // Another page is not the end of it.
  one.click('Appearance');
  one.click('Defaults');
  expect(text(one)).toContain('Saved.');
  one.click('Close settings');
  one.click('Settings');
  one.click('Defaults');
  expect(text(one)).not.toContain('Saved.');
  expect(choosers.now(one.page, settle)).toBe('Never');
  // The next change goes over the one that was saved.
  choosers.choose(one.page, settle, '1 day');
  expect(lastSet(one)).toMatchObject({ body: { value: 1 }, stamp: 5 });
});

test('a change that is refused after the settings were closed is still told', async () => {
  const one = openPage([], { settings: { page: 'defaults' } });
  choosers.choose(one.page, settle, 'Never');
  one.click('Close settings');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('value.set'), 'newer');
  });
  await one.settled();
  one.click('Settings');
  one.click('Defaults');
  expect(text(one)).toContain('Not saved: it was changed somewhere else just now.');
});

test('it is said which sessions never settle by themselves', () => {
  const { page } = openPage([], { settings: { page: 'defaults' } });
  expect(page.textContent).toContain(
    'Nor does the Director, or a session that reports to another.',
  );
});
