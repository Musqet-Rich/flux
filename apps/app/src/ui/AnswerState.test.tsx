// @vitest-environment happy-dom
import type { FoundSignIn, SessionState } from '@flux/protocol';
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { box as home } from '../../test/hand-line.ts';
import { madeRow, madeState } from '../../test/made-row.ts';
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
const route = {
  ...key,
  id: `${key.id.slice(0, -1)}2`,
  name: 'ANTHROPIC_BASE_URL',
  address: { origin: 'https://one.invalid', hasPath: false, hash: 'A'.repeat(43) },
};
const asking = (more: Partial<SessionState>) => ({
  state: madeState({ run: 'needs_you', since: 1, ...more }),
});
const opened = (more: Partial<SessionState>): OpenPage => {
  const one = openChat(asking(more));
  vi.advanceTimersByTime(500);
  return one;
};
const becomes = (one: OpenPage, more: Partial<SessionState>): void => {
  one.box(() => {
    one.seam.line.live('session', madeRow('one', asking(more)));
  });
  vi.advanceTimersByTime(500);
};
const goAway = (one: OpenPage): void => {
  one.box(() => {
    one.seam.line.events.closed();
  });
};
const said = ({ page }: OpenPage): string => page.querySelector('section.why')?.textContent ?? '';
const saved = ({ seam }: OpenPage): unknown[] =>
  seam.line.asked('value.set').map(({ params }) => params);
const costs = ({ page }: OpenPage): string[] =>
  [...page.querySelectorAll('.found .costs')].map(({ textContent }) => textContent);
const current = `box/${home}/current`;
// Two accounts are signed in at the box, and `more` is known of it.
const accounts = (one: OpenPage, ...more: string[]): void => {
  one.box(() => {
    one.seam.line.entries(
      madeValue(60, 'account', { id: 'key', name: 'Team key', type: 'api' }),
      madeValue(61, 'account.state', { account: 'key', signedIn: true, readAt: 1 }),
      madeValue(62, 'account', { id: 'plan', name: 'Work plan', type: 'subscription' }),
      madeValue(63, 'account.state', { account: 'plan', signedIn: true, readAt: 1 }),
      ...more,
    );
  });
  vi.advanceTimersByTime(500);
};

test('without a connection "go on" says that it waits, and to keep the page open', () => {
  const one = opened({ why: 'cut' });
  goAway(one);
  one.click('Go on');
  expect(said(one)).toContain('Waits for a connection. Keep this page open.');
});

test('with one it says so only while its box does not have it', () => {
  const one = opened({ why: 'cut' });
  one.click('Go on');
  expect(said(one)).not.toContain('Waits for');
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('command.send'), {});
  });
  expect(said(one)).toContain('Waits for its box.');
});

test('and so does an answer', () => {
  const one = opened({ why: 'sign_in', foundSignIns: [key] });
  goAway(one);
  one.click('Use it');
  expect(said(one)).toContain('can be reached. Keep this page open until then.');
});

test('that an answer was not saved is said of that question, not when it is asked anew', async () => {
  const question = { why: 'sign_in', foundSignIns: [key] };
  const one = opened(question);
  one.click('Use it');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('value.set'), 'newer');
  });
  await one.settled();
  expect(said(one)).toContain('Not saved');
  becomes(one, { run: 'working' });
  becomes(one, { ...question, since: 2 });
  expect(said(one)).toContain('ANTHROPIC_API_KEY');
  expect(said(one)).not.toContain('Not saved');
});

test('what costs stands out, for what was found and for an account', () => {
  expect(costs(opened({ why: 'sign_in', foundSignIns: [key, route] }))).toEqual([
    'It costs per use.',
  ]);
  const one = opened({ why: 'other_account' });
  accounts(one);
  expect(costs(one)).toEqual(['An API account. It costs per use.']);
});

test('each account is read out with who pays, whatever its id is', () => {
  const one = opened({ why: 'other_account' });
  one.box(() => {
    one.seam.line.entries(
      madeValue(60, 'account', { id: 'team one', name: 'Team key', type: 'api' }),
      madeValue(61, 'account.state', { account: 'team one', signedIn: true, readAt: 1 }),
      madeValue(62, 'account', { id: 'plan', name: 'Work plan', type: 'subscription' }),
      madeValue(63, 'account.state', { account: 'plan', signedIn: true, readAt: 1 }),
    );
  });
  const about = [...one.page.querySelectorAll('.found button')].map((button) =>
    String(button.getAttribute('aria-describedby'))
      .split(' ')
      .map((id) => one.page.querySelector(`[id="${id}"]`)?.textContent),
  );
  expect(about).toEqual([
    ['An API account. It costs per use.'],
    ['A subscription. It does not cost per use.'],
  ]);
});

test('that at most one can pay is not said with only one that pays', () => {
  const one = opened({ why: 'sign_in', foundSignIns: [key, route] });
  expect(one.page.querySelectorAll('.found li')).toHaveLength(2);
  expect(said(one)).not.toContain('At most one');
});

test('an account is picked in place of the pick that was in sight', () => {
  const one = opened({ why: 'other_account' });
  const pick = madeValue(70, 'setting', { name: current, value: 'plan' });
  accounts(one, pick);
  one.click('Use Team key');
  const { stamp } = JSON.parse(pick) as { stamp: number };
  expect(saved(one)).toEqual([{ kind: 'setting', body: { name: current, value: 'key' }, stamp }]);
});

test('an account does not count as picked if the list changed under the finger', () => {
  const one = opened({ why: 'other_account' });
  accounts(one);
  act(() => {
    one.button('Use Team key').dispatchEvent(new Event('pointerdown', { bubbles: true }));
  });
  one.box(() => {
    one.seam.line.entries(
      madeValue(71, 'account.state', { account: 'plan', signedIn: false, readAt: 2 }),
    );
  });
  vi.advanceTimersByTime(500);
  one.click('Use Team key');
  expect(saved(one)).toEqual([]);
  one.click('Use Team key');
  expect(saved(one)).toHaveLength(1);
});

test('what is said of the queue is right before the messages are here', () => {
  const one = openChat({ ...asking({ why: 'cut' }), queued: 1 }, [], undefined, false);
  expect(said(one)).toContain('is not told to look first');
});

test('and goes by the messages once they are here', () => {
  const one = openChat({ ...asking({ why: 'cut' }), queued: 1 });
  expect(said(one)).toContain('it looks first');
});
