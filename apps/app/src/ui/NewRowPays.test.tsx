// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { choosers } from '../../test/choosers.ts';
import { box as home } from '../../test/hand-line.ts';
import { madeInfo, madeOffers } from '../../test/made-offers.ts';
import { noon } from '../../test/made-row.ts';
import type { NewPage } from '../../test/new-screen.ts';
import { goodAccount, newScreen, onScreen, paidAccount } from '../../test/new-screen.ts';

// Who pays for a new session: on the screen, or in a menu if it is as usual.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const ready = (): NewPage => {
  const one = newScreen();
  one.says(['box.info', { ...madeInfo('Harbour', [madeOffers()]), features: ['worktree'] }]);
  return one;
};
const inMenu = ({ page }: NewPage, label: string): string =>
  choosers.of(page, label).closest('.new-menu')?.textContent ?? '';

const signedIn = (account: string, more = {}): [string, object] => [
  'account.state',
  { account, signedIn: true, readAt: noon, ...more },
];
const picked = (value: string): [string, object] => [
  'setting',
  { name: `box/${home}/current`, value },
];

test('the normal sign-in stands in More, and still tells Start what it comes to', () => {
  const one = ready();
  one.says(['account', goodAccount], signedIn(goodAccount.id));
  const pays = 'Uses the subscription Work plan.';
  expect(onScreen(one)).not.toContain(pays);
  expect(inMenu(one, 'Reports to')).toContain(pays);
  const about = one.button('Start').getAttribute('aria-describedby');
  expect(one.page.querySelector(`[id="${String(about)}"]`)?.textContent).toBe(pays);
});

test.each<[string, [string, object][], string]>([
  ['the box has not said it', [], 'has not said yet which Claude sign-in it uses'],
  [
    'it is not known whether it is signed in',
    [['account', goodAccount], picked('plan')],
    'Uses the subscription Work plan.',
  ],
  [
    'an API account was picked',
    [['account', goodAccount], signedIn(goodAccount.id), ['account', paidAccount], picked('key')],
    'It costs per use.',
  ],
  [
    'it is signed out',
    [['account', goodAccount], picked('plan'), signedIn('plan', { signedIn: false })],
    'Work plan',
  ],
])('who pays is on the screen if %s', (_, said, words) => {
  const one = ready();
  one.says(...said);
  expect(onScreen(one)).toContain(words);
  expect(one.page.querySelectorAll('.pays')).toHaveLength(1);
});

test('another coding tool is in the row, and who pays for it is on the screen', () => {
  const one = newScreen();
  one.says(['box.info', madeInfo('Harbour', [madeOffers(), madeOffers({ id: 'pi' })])]);
  one.says(['account', goodAccount], signedIn(goodAccount.id));
  choosers.choose(one.page, 'Coding tool', 'Pi 1.0.0');
  expect(
    [...one.page.querySelectorAll('.quiet[aria-label^="Model"] .ell')].map(
      (each) => each.textContent,
    ),
  ).toEqual(['Pi', 'Large', 'Default']);
  expect(onScreen(one)).toContain('It is not known who pays for Pi.');
});
