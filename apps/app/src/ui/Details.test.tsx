// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { detailsPage } from '../../test/details-page.ts';
import type { DetailsPage } from '../../test/details-page.ts';
import { idOf, noon } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const beside = { isRoomy: true };
const costs = ({ seam }: DetailsPage): number => seam.line.asked('session.cost').length;
const says = (one: DetailsPage, dollars: number | null, unpriced: string[]): Promise<void> => {
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('session.cost'), { dollars, unpriced });
  });
  return one.settled();
};
const main = ({ page }: DetailsPage): HTMLElement | null => page.querySelector('main');

test('where there is room they are beside the chat, and the button closes and opens them', () => {
  const one = detailsPage({}, { ...beside, isDetails: undefined });
  expect(one.details()?.tagName).toBe('ASIDE');
  expect(one.button('Details').getAttribute('aria-expanded')).toBe('true');
  one.click('Close details');
  expect(one.details()).toBeNull();
  expect(document.activeElement).toBe(one.button('Details'));
  one.click('Details');
  expect(one.details()).not.toBeNull();
  one.click('Details');
  expect(one.details()).toBeNull();
});

test('made big they lie over the chat, which is then out of reach and not read', () => {
  const one = detailsPage({ turn: { id: 'turn-2', openedBy: 'message', ended: 5 } }, beside);
  one.click('Expand details');
  expect(main(one)?.inert).toBe(true);
  one.box(() => {
    one.seam.line.page([], 0);
  });
  expect(one.seam.line.asked('value.set')).toHaveLength(0);
  one.click('Shrink details');
  expect(main(one)?.inert).toBe(false);
  expect(one.seam.line.last('value.set').params).toMatchObject({
    body: { name: 'seen', value: 'turn-2' },
  });
});

test('big and closed, the chat is back and its button has the focus', () => {
  const one = detailsPage({}, beside);
  one.click('Expand details');
  one.click('Close details');
  expect(main(one)?.inert).toBe(false);
  expect(document.activeElement).toBe(one.button('Details'));
});

test('on a phone they are over the chat with a way back, and hold the focus', () => {
  const one = detailsPage({}, { isPhone: true, isDetails: undefined });
  expect(one.details()).toBeNull();
  one.click('Details');
  expect(one.details()?.tagName).toBe('DIALOG');
  expect(document.activeElement?.textContent).toBe('one');
  one.click('Back to the chat');
  expect(one.details()).toBeNull();
});

const begun = { turn: { id: 'turn-2', openedBy: 'message', ended: 5 } } as const;
const marks = (one: DetailsPage): number => {
  one.box(() => {
    one.seam.line.page([], 0);
  });
  return one.seam.line.asked('value.set').length;
};

test('on a phone they hide the chat, so its result is read only once they are closed', () => {
  const one = detailsPage(begun, { isPhone: true });
  expect(marks(one)).toBe(0);
  one.click('Back to the chat');
  expect(one.seam.line.last('value.set').params).toMatchObject({ body: { name: 'seen' } });
});

test('made big over the chat they hide it as well', () => {
  const one = detailsPage(begun);
  one.click('Expand details');
  expect(marks(one)).toBe(0);
  one.click('Close details');
  expect(one.seam.line.last('value.set').params).toMatchObject({ body: { name: 'seen' } });
});

test('another session has its own, and one that is gone has none', () => {
  const one = detailsPage({}, beside);
  act(() => {
    one.parts.navigation.open(idOf('two'));
  });
  expect(one.details()?.querySelector('h2')?.textContent).toBe('two');
  act(() => {
    one.parts.navigation.open(idOf('nobody'));
  });
  expect(one.details()).toBeNull();
});

test('of another agent than Claude Code it is said that nobody knows who pays', () => {
  const one = detailsPage();
  one.box(() => {
    one.seam.line.entries(
      madeValue(7, 'account', { id: 'plan', name: 'Work plan', type: 'subscription' }),
      madeValue(8, 'setting', { name: `box/${idOf('one').slice(0, 22)}/current`, value: 'plan' }),
    );
  });
  expect(one.text()).toContain('Work plan');
  one.goesOn({}, { agent: 'pi' });
  expect(one.text()).toContain('Who paysIt is not known who pays for Pi.');
  expect(one.text()).not.toContain('Work plan');
});

test('the status has its reason, and who pays is said once it is known', () => {
  const one = detailsPage({ run: 'needs_you', why: 'question' });
  expect(one.text()).toContain('Needs you. Has a question for you');
  expect(one.text()).not.toContain('Account');
  one.box(() => {
    const account = { id: 'key', name: 'Team key', type: 'api', limit: null };
    one.seam.line.entries(
      madeValue(7, 'account', account),
      madeValue(8, 'account.using', { account: 'key' }),
      madeValue(9, 'setting', { name: `box/${idOf('one').slice(0, 22)}/current`, value: 'key' }),
    );
  });
  expect(one.text()).toContain('Uses the API account Team key. It costs per use.');
  one.box(() => {
    const state = { account: 'key', signedIn: false, readAt: one.parts.clock.now() };
    one.seam.line.entries(madeValue(10, 'account.state', state));
  });
  // Nobody is sending anything here.
  expect(one.text()).toContain('It costs per use. It is signed out there.');
});

test('it can be settled from here, and brought back', () => {
  const one = detailsPage();
  one.click('Snooze until tomorrow');
  expect(one.seam.line.last('value.set').params).toMatchObject({
    session: idOf('one'),
    body: { name: 'place', value: { place: 'snoozed' } },
  });
  one.goesOn({}, { place: { place: 'settled', at: one.parts.clock.now(), turn: 'turn-1' } });
  one.click('Bring back to inbox');
  expect(one.seam.line.last('value.set').params).toMatchObject({
    body: { name: 'place', value: { place: 'normal' } },
  });
});

test('it can be deleted from here, and then its place says where to find it', () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(0);
  const one = detailsPage();
  one.click('Delete…');
  now.mockReturnValue(1000);
  one.click('Delete');
  expect(one.seam.line.last('value.set').params).toMatchObject({
    kind: 'session.deleted',
    session: idOf('one'),
    body: { deleted: true },
  });
  one.goesOn({}, { deleted: one.parts.clock.now() });
  expect(one.details()).toBeNull();
  expect(one.page.querySelector('main')?.textContent).toContain('This session was deleted.');
  now.mockRestore();
});

test('the cost is asked when the fold is opened, and again when a turn is over', async () => {
  const one = detailsPage();
  expect(costs(one)).toBe(0);
  one.click('SessionLarge, on Harbour');
  // The answer brings no line of its own, so nothing below it moves.
  const names = (): (string | null)[] =>
    [...one.page.querySelectorAll('.foldin dt')].map(({ textContent }) => textContent);
  const before = names();
  expect(before).toContain('Cost');
  expect(one.text()).toContain('CostNot known yet');
  await says(one, 1.5, []);
  expect(one.text()).toContain('Cost$1.50 at API prices');
  expect(names()).toEqual(before);
  one.goesOn({ turn: { id: 'turn-2', openedBy: 'message' } });
  one.goesOn({ turn: { id: 'turn-2', openedBy: 'message', ended: 9 } });
  expect(costs(one)).toBe(3);
  await says(one, 1.5, ['odd-1']);
  expect(one.text()).toContain('and more for odd-1: price unknown');
});

test('a cost that its box does not say is called not known yet', async () => {
  const one = detailsPage();
  one.click('SessionLarge, on Harbour');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('session.cost'), 'unsupported');
  });
  await one.settled();
  expect(one.text()).toContain('BoxHarbour');
  expect(one.text()).toContain('CostNot known yet');
});

test('nothing used is said only once no turn is under way', async () => {
  const one = detailsPage({ turn: { id: 'turn-1', openedBy: 'message' } });
  one.click('SessionLarge, on Harbour');
  await says(one, null, []);
  expect(one.text()).toContain('CostNot known yet');
  one.goesOn({ turn: { id: 'turn-1', openedBy: 'message', ended: 9 } });
  expect(one.text()).toContain('CostNot known yet');
  await says(one, null, []);
  expect(one.text()).toContain('CostNothing yet');
});
