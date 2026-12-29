// @vitest-environment happy-dom
import type { FoundSignIn } from '@flux/protocol';
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { box as home, result } from '../../test/hand-line.ts';
import { idOf, madeRow, madeState } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';
import { openChat } from '../../test/open-chat.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const key: FoundSignIn = {
  id: 'found-found-found-found-found-found-found-1',
  name: 'ANTHROPIC_API_KEY',
  place: 'environment',
  from: 'environment',
};
const address = { origin: 'https://one.invalid', hasPath: false, hash: 'A'.repeat(43) };
const where: FoundSignIn = {
  ...key,
  id: `${key.id.slice(0, -1)}3`,
  name: 'ANTHROPIC_BASE_URL',
  from: 'repo',
  address,
};
const asking = (...foundSignIns: FoundSignIn[]) => ({
  state: madeState({ run: 'needs_you', why: 'sign_in', foundSignIns }),
});
const wait = (time = 500): void => {
  vi.advanceTimersByTime(time);
};
const asked = (...all: FoundSignIn[]): OpenPage => {
  const one = openChat(asking(...all));
  wait();
  return one;
};
const said = ({ page }: OpenPage): string => page.querySelector('section.why')?.textContent ?? '';
const saved = ({ seam }: OpenPage): unknown[] =>
  seam.line.asked('value.set').map(({ params }) => params);
const nameOf = ({ id }: FoundSignIn): string => `box/${home}/sign-in/${id}`;
const press = (one: OpenPage, name: string): void => {
  act(() => {
    one.button(name).dispatchEvent(new Event('pointerdown', { bubbles: true }));
  });
};

test('the chat says what its session waits for, and has the box look again, once', () => {
  const state = madeState({ run: 'waiting_for_account', why: 'no_account' });
  const one = openChat({ state });
  expect(said(one)).toContain('Claude Code is not signed in');
  expect(one.page.querySelector('section.why code')?.textContent).toBe('claude auth login');
  wait();
  one.click('Look again');
  one.click('Look again');
  const sent = one.seam.line.asked('command.send').map(({ params }) => params);
  expect(sent).toMatchObject([{ name: 'session.continue', to: idOf('one') }]);
  const { id } = one.seam.line.last('command.send').params as { id: string };
  one.box(() => {
    one.seam.line.entries(result(70, { id, state: 'failed', code: 'not_possible' }));
  });
  one.click('Look again');
  expect(one.seam.line.asked('command.send')).toHaveLength(2);
});

test('without a Claude Code there is nothing to look at again', () => {
  const one = openChat({ state: madeState({ run: 'needs_you', why: 'no_agent' }) });
  expect(said(one)).toContain('Install it there');
  expect(() => one.button('Look again')).toThrow('there is no button');
});

test.each([
  ['Use it', 'use'],
  ["Don't use it", 'picked'],
])('"%s" answers for what was shown, once', async (label, answer) => {
  const one = asked(where);
  expect(said(one)).toContain('https://one.invalid');
  one.click(label);
  one.click(label);
  const { name, place, from } = where;
  const value = { answer, name, place, from, address };
  expect(saved(one)).toEqual([
    { kind: 'setting', body: { name: nameOf(where), value }, stamp: null },
  ]);
  expect(said(one)).toContain('Sending your answer.');
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('value.set'), { stamp: 9 });
  });
  await one.settled();
  expect(said(one)).not.toContain('Sending your answer.');
});

test('nothing is answered by itself, nor by a tap on what has only just come', () => {
  const one = openChat(asking(key));
  one.click('Use it');
  expect(saved(one)).toEqual([]);
  wait();
  one.click('Use it');
  expect(saved(one)).toHaveLength(1);
});

test('if what is asked changes under the finger, the tap does not count', () => {
  const one = asked(where);
  press(one, 'Use it');
  const other = { ...where, address: { ...address, origin: 'https://two.invalid' } };
  one.box(() => {
    one.seam.line.live('session', madeRow('one', asking(other)));
  });
  wait();
  one.click('Use it');
  expect(saved(one)).toEqual([]);
  expect(said(one)).toContain('https://two.invalid');
  one.click('Use it');
  expect(saved(one)).toMatchObject([{ body: { value: { address: other.address } } }]);
});

test('an answer given somewhere else stands, and the next one goes by it', async () => {
  const one = asked(key);
  one.click('Use it');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('value.set'), 'newer');
  });
  await one.settled();
  expect(said(one)).toContain('it was answered somewhere else just now');
  const { name, place, from } = key;
  const text = madeValue(60, 'setting', {
    name: nameOf(key),
    value: { answer: 'picked', name, place, from },
  });
  one.box(() => {
    one.seam.line.entries(text);
  });
  expect(said(one)).toContain('Your last answer: no.');
  one.click('Use it');
  expect(saved(one)).toHaveLength(1);
  wait();
  one.click('Use it');
  const { stamp } = JSON.parse(text) as { stamp: number };
  expect(saved(one).at(-1)).toMatchObject({ stamp });
});

test('each thing found has its own answer, and with two that pay it says so', () => {
  const token = { ...key, id: `${key.id.slice(0, -1)}2`, name: 'ANTHROPIC_AUTH_TOKEN' };
  const one = asked(key, token);
  expect(said(one)).toContain('At most one of these can pay');
  const [, second] = [...one.page.querySelectorAll<HTMLElement>('.found li')];
  act(() => {
    second?.querySelector('button')?.click();
  });
  expect(saved(one)).toMatchObject([
    { body: { name: nameOf(token), value: { name: token.name } } },
  ]);
  expect(said(asked(where))).not.toContain('At most one');
});

test('with one of two answered the focus stays with the question', () => {
  const one = asked(key, where);
  one.button('Use it').focus();
  one.box(() => {
    one.seam.line.live('session', madeRow('one', asking(where)));
  });
  expect(document.activeElement).toBe(one.page.querySelector('section.why'));
});

test('an account is picked by its name, after it says who pays, and never by itself', () => {
  const one = openChat({ state: madeState({ run: 'waiting_for_account', why: 'no_account' }) });
  one.box(() => {
    one.seam.line.entries(
      madeValue(60, 'account', { id: 'team', name: 'Team key', type: 'api' }),
      madeValue(61, 'account.state', { account: 'team', signedIn: true, readAt: 1 }),
    );
  });
  one.click('Use Team key');
  expect(saved(one)).toEqual([]);
  wait();
  expect(said(one)).toContain('Team keyAn API account. It costs per use.Use Team key');
  expect(saved(one)).toEqual([]);
  one.click('Use Team key');
  one.click('Use Team key');
  const body = { name: `box/${home}/current`, value: 'team' };
  expect(saved(one)).toEqual([{ kind: 'setting', body, stamp: null }]);
});

test('what a button does cannot change under the finger', () => {
  const one = asked(key);
  press(one, 'Look again');
  one.box(() => {
    const state = madeState({ run: 'needs_you', why: 'held' });
    one.seam.line.live('session', madeRow('one', { state }));
  });
  wait();
  one.click('Go on');
  expect(one.seam.line.asked('command.send')).toEqual([]);
});

const pays = ({ page }: OpenPage): string[] =>
  [...page.querySelectorAll('.found button')].map((button) => {
    const ids = String(button.getAttribute('aria-describedby')).split(' ');
    return ids.map((id) => page.querySelector(`[id="${id}"]`)?.textContent).join(' ');
  });

test('each button is read out with who pays', () => {
  const costs = 'ANTHROPIC_API_KEY It costs per use.';
  expect(pays(asked(key))).toEqual([costs, costs]);
  const one = openChat({ state: madeState({ run: 'needs_you', why: 'other_account' }) });
  one.box(() => {
    one.seam.line.entries(
      madeValue(60, 'account', { id: 'key', name: 'One person', type: 'api' }),
      madeValue(61, 'account.state', { account: 'key', signedIn: true, readAt: 1 }),
      madeValue(62, 'account', { id: 'plan', name: 'One person', type: 'subscription' }),
      madeValue(63, 'account.state', { account: 'plan', signedIn: true, readAt: 1 }),
    );
  });
  expect(pays(one)).toEqual([
    'An API account. It costs per use.',
    'A subscription. It does not cost per use.',
  ]);
});
