// @vitest-environment happy-dom
import { expect, test } from 'vitest';

import { madeInfo, madeOffers } from '../../test/made-offers.ts';
import type { NewPage } from '../../test/new-screen.ts';
import { goodAccount, newScreen, onScreen } from '../../test/new-screen.ts';
import { watched } from '../connection/watched.ts';

// The box looks who is signed in there when somebody is about to begin a session.

const asked = ({ seam }: NewPage): number =>
  seam.lines.flatMap((line) => line.asked('account.look')).length;
const can = (one: NewPage, features = ['look-account']): void => {
  one.says(['box.info', { ...madeInfo('Harbour', [madeOffers()]), features }]);
};
const answers = async (one: NewPage, looked: object): Promise<void> => {
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('account.look'), looked);
  });
  await one.settled();
};
const state = (signedIn: boolean): [string, object] => [
  'account.state',
  { account: goodAccount.id, signedIn, readAt: 1000 },
];

test('it is asked once when the screen is there, and again when the person comes back to it', () => {
  const shown = watched(true);
  const one = newScreen({ shown });
  can(one);
  expect(asked(one)).toBe(1);
  one.says(['account', goodAccount], state(true));
  expect(asked(one)).toBe(1);
  one.box(() => {
    shown.set(false);
  });
  expect(asked(one)).toBe(1);
  one.box(() => {
    shown.set(true);
  });
  expect(asked(one)).toBe(2);
});

test('while nobody is signed in the person can ask, and after that there is nothing to ask', async () => {
  const one = newScreen();
  can(one);
  one.says(['account', goodAccount], ['account.using', { account: goodAccount.id }], state(false));
  expect(onScreen(one)).toContain('It is signed out there');
  // The one that began with the screen is not over yet.
  expect(one.button('Looking…').getAttribute('aria-disabled')).toBe('true');
  one.click('Looking…');
  expect(asked(one)).toBe(1);
  await answers(one, {});
  one.click('Look again');
  expect(asked(one)).toBe(2);
  one.says(state(true));
  expect(onScreen(one)).not.toContain('signed out');
  expect(() => one.button('Look again')).toThrow('there is no button');
});

test('a box that says no to it changes nothing on the screen', async () => {
  const one = newScreen();
  can(one);
  one.says(['account', goodAccount], state(true));
  const before = onScreen(one);
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('account.look'), 'failed');
  });
  await one.settled();
  expect(onScreen(one)).toBe(before);
});

test('a box that cannot do it is never asked, and there is no button', () => {
  const one = newScreen();
  can(one, ['worktree']);
  one.says(['account', goodAccount], ['account.using', { account: goodAccount.id }], state(false));
  expect(asked(one)).toBe(0);
  expect(() => one.button('Look again')).toThrow('there is no button');
});

test('it says when the box has looked, or that it could not tell', async () => {
  const one = newScreen();
  can(one);
  one.says(['account', goodAccount], ['account.using', { account: goodAccount.id }], state(false));
  const at = new Date();
  at.setHours(9, 5, 0, 0);
  await answers(one, { at: at.getTime() });
  expect(onScreen(one)).toContain('Looked at 09:05.');
  one.click('Look again');
  expect(onScreen(one)).not.toContain('Looked at');
  expect(onScreen(one)).toContain('Looking…');
  await answers(one, { at: null });
  expect(onScreen(one)).toContain('Your box could not tell just now.');
  // One that says no time, or no to it, leaves only the button.
  one.click('Look again');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('account.look'), 'failed');
  });
  await one.settled();
  expect(onScreen(one)).not.toContain('could not tell');
  expect(one.button('Look again').getAttribute('aria-disabled')).toBe('false');
});
