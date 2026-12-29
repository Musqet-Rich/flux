// @vitest-environment happy-dom
import { expect, test } from 'vitest';

import { box as home } from '../../test/hand-line.ts';
import type { NewPage } from '../../test/new-screen.ts';
import { goodAccount, newScreen, second } from '../../test/new-screen.ts';

const said = ({ page }: NewPage): string => page.querySelector('main')?.textContent ?? '';
const state = ({ page }: NewPage): string | undefined =>
  page.querySelector('.starting output')?.textContent;
const begin = (text: string, folder: string): NewPage & { id: string } => {
  const one = newScreen();
  one.type('Message', text);
  one.type('Folder', folder);
  one.click('Start');
  return { ...one, id: String(one.opens()[0]?.id) };
};
const picks = (one: NewPage): void => {
  one.says(
    ['account', goodAccount],
    ['setting', { name: `box/${home}/current`, value: goodAccount.id }],
  );
};

test('that there is no such folder is said until the folder or the box is another', () => {
  const one = begin('Go', '/gone');
  const refused = (at: number): void => {
    one.ends(String(one.opens()[at]?.id), 'failed', 'not_possible');
  };
  refused(0);
  // What is written has nothing to do with it.
  one.type('Message', 'Go on');
  one.type('Folder', '/gone ');
  expect(state(one)).toContain('There is no folder /gone');
  one.type('Folder', '/work');
  expect(state(one)).toBe('');
  one.click('Start');
  refused(1);
  expect(state(one)).toContain('There is no folder /work');
  one.box(() => {
    one.parts.fresh.box.set(second);
  });
  expect(state(one)).toBe('');
});

test('another folder does not hide a refusal that is not about it', () => {
  const one = begin('Go', '/work');
  one.ends(one.id, 'failed', 'failed');
  one.type('Folder', '/shop');
  expect(state(one)).toContain('The disk of');
});

test('who pays is read out with the field and with Start', () => {
  const one = newScreen();
  picks(one);
  const about = (each: Element): string | null | undefined =>
    one.page.querySelector(`[id="${each.getAttribute('aria-describedby')}"]`)?.textContent;
  expect(about(one.field('Message'))).toBe('Uses the subscription Work plan.');
  expect(about(one.button('Start'))).toBe('Uses the subscription Work plan.');
});

test('without a line who pays is still there, and a start is taken', () => {
  const one = newScreen();
  picks(one);
  one.type('Message', 'Go');
  one.box(() => {
    one.seam.line.events.closed();
  });
  expect(said(one)).toContain('Uses the subscription Work plan.');
  one.click('Start');
  expect(state(one)).toContain('There is no connection.');
});

test('on a phone that shows the list again the session does not open by itself', () => {
  const one = newScreen({ isPhone: true });
  one.click('New');
  one.type('Message', 'Go');
  one.click('Start');
  one.click('Back');
  one.begins(String(one.opens()[0]?.id), 'new');
  expect(one.parts.fresh.draft.now()).toBe('');
  expect(one.parts.navigation.now()).toEqual({ session: undefined, isChat: false });
});
