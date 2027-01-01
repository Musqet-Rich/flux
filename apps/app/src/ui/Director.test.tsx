// @vitest-environment happy-dom
import type { SessionRow } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { choosers } from '../../test/choosers.ts';
import type { DetailsPage } from '../../test/details-page.ts';
import { detailsPage } from '../../test/details-page.ts';
import { idOf, madeRow } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';
import type { NewPage } from '../../test/new-screen.ts';
import { newScreen, onScreen } from '../../test/new-screen.ts';

const { choose, dialog, names, now } = choosers;
type Page = Pick<DetailsPage, 'box' | 'seam'>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

// With what is said of the session itself unfolded.
const atDetails = (): DetailsPage => {
  const one = detailsPage({}, { isRoomy: true });
  one.box(() => {
    one.parts.panel.change({ folds: ['Session'] });
  });
  return one;
};
const director = ({ box, seam }: Page, name: string | null, seq = 20): void => {
  box(() => {
    const value = name === null ? null : idOf(name);
    seam.line.entries(madeValue(seq, 'setting', { name: 'director', value }));
  });
};
const lists = ({ box, seam }: Page, ...rows: SessionRow[]): void => {
  box(() => {
    for (const row of rows) seam.line.live('session', row);
  });
};
const changes = ({ seam }: Page): unknown[] =>
  seam.line.asked('value.set').map(({ params }) => (params as { body: unknown }).body);
// Once the question has been in sight for a while, as a tap before that does not count.
const press = (one: DetailsPage, name: string): void => {
  vi.advanceTimersByTime(500);
  one.box(() => {
    [...dialog(document.body).querySelectorAll('button')]
      .find(({ textContent }) => textContent === name)
      ?.click();
  });
};
const asked = (): Element | null => document.querySelector('dialog.asked');

test('without a Director a session is made it at once', () => {
  const one = atDetails();
  expect(one.text()).toContain('Reports toYou');
  expect(one.text()).not.toContain('Role');
  one.click('Make it the Director');
  expect(asked()).toBeNull();
  expect(changes(one)).toEqual([{ name: 'director', value: idOf('one') }]);
});

test('if there is one, it is said first what becomes of it, and it can be left so', () => {
  const one = atDetails();
  director(one, 'two');
  one.click('Make it the Director…');
  expect(asked()?.textContent).toContain(
    '“two” becomes an ordinary session, and the Leads report to the new one.',
  );
  press(one, 'Leave it as it is');
  expect(asked()).toBeNull();
  expect(changes(one)).toEqual([]);
  one.click('Make it the Director…');
  press(one, 'Make it the Director');
  expect(changes(one)).toEqual([{ name: 'director', value: idOf('one') }]);
  expect(asked()).toBeNull();
});

test('a question that another phone has answered goes, and does not come back by itself', () => {
  const one = atDetails();
  director(one, 'two');
  one.click('Make it the Director…');
  // It would now ask the opposite, under the same finger.
  director(one, 'one', 21);
  expect(asked()).toBeNull();
  director(one, 'two', 22);
  expect(asked()).toBeNull();
  one.click('Make it the Director…');
  director(one, null, 23);
  director(one, 'two', 24);
  expect(asked()).toBeNull();
  expect(changes(one)).toEqual([]);
});

test('the Director can stop being it, and has nothing that would be refused', () => {
  const one = atDetails();
  director(one, 'one');
  expect(one.text()).toContain('RoleDirector');
  expect(() => one.button('Settle')).toThrow('there is no button');
  expect(() => one.button('Delete…')).toThrow('there is no button');
  const button = one.button('Have no Director…');
  button.focus();
  one.click('Have no Director…');
  expect(asked()?.textContent).toContain('wait for a new Director');
  press(one, 'Have no Director');
  expect(changes(one)).toEqual([{ name: 'director', value: null }]);
  director(one, null, 21);
  // The same button, now for the way back, and it still has the focus.
  expect(one.button('Make it the Director')).toBe(button);
  expect(document.activeElement).toBe(button);
});

test('one in a team says what it is and opens its manager, and cannot be the Director', () => {
  const one = atDetails();
  director(one, 'two');
  one.goesOn({}, { reportsTo: 'director' });
  expect(one.text()).toContain('RoleLead');
  expect(one.text()).not.toContain('Make it the Director');
  one.button('two').focus();
  one.click('two');
  expect(one.parts.navigation.now().session).toBe(idOf('two'));
  // What was pressed is gone, and the focus is at the chat of the one that was opened.
  expect(document.activeElement).toBe(one.page.querySelector('[data-focus="chat"]'));
});

test('a manager that is not there is said, and nothing opens', () => {
  const one = atDetails();
  director(one, null);
  one.goesOn({}, { reportsTo: 'director' });
  expect(one.text()).toContain('Reports toNobody until there is a Director');
  one.goesOn({}, { reportsTo: idOf('gone') });
  expect(one.text()).toContain('RoleBuilder');
  expect(one.text()).toContain('Reports toA Lead that is not there any more');
});

test('on a phone what came of it is said where it can be seen, as the details cover the rest', async () => {
  const one = detailsPage({}, { isRoomy: false });
  one.box(() => {
    one.parts.panel.change({ folds: ['Session'] });
  });
  one.click('Make it the Director');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('value.set'), 'newer', '');
  });
  await one.settled();
  expect(document.querySelectorAll('.toasts')).toHaveLength(1);
  expect(document.querySelector('dialog.details .toasts')?.textContent).toContain(
    'The Director was not changed. It was changed somewhere else just now.',
  );
});

test('an agent that may not be the Director is not offered it', () => {
  const one = atDetails();
  one.goesOn({}, { agent: 'pi' });
  expect(one.text()).not.toContain('Make it the Director');
});

const fresh = (): NewPage => {
  const one = newScreen();
  lists(
    one,
    madeRow('boss'),
    madeRow('lead', { reportsTo: 'director' }),
    madeRow('builder', { reportsTo: idOf('lead') }),
  );
  director(one, 'boss');
  one.says(['box.info', { version: '3.0.0', features: ['open-director'] }]);
  one.click('More');
  return one;
};
const args = (one: NewPage): object => one.opens().at(-1)?.args as object;

test('a new session reports to nobody unless a Lead or the Director is chosen', () => {
  const one = fresh();
  expect(now(one.page, 'Reports to')).toBe('Nobody');
  expect(names(one.page, 'Reports to')).toEqual([
    'Nobody',
    'Nobody, as the Director',
    'Director',
    'Lead: lead',
  ]);
  choose(one.page, 'Reports to', 'Lead: lead');
  one.type('Message', 'Go');
  one.click('Start');
  expect(args(one)).toMatchObject({ reportsTo: idOf('lead') });
  expect(choosers.of(one.page, 'Reports to').disabled).toBe(true);
});

test('a Lead that goes meanwhile leaves the choice, which is said also while More is closed', () => {
  const one = fresh();
  choose(one.page, 'Reports to', 'Lead: lead');
  one.click('More: Under lead');
  lists(one, madeRow('lead', { reportsTo: 'director', deleted: 5 }));
  expect(now(one.page, 'Reports to')).toBe('Nobody');
  expect(onScreen(one)).toContain(
    'The Lead that was chosen is not there any more, so it reports to nobody.',
  );
  one.type('Message', 'Go');
  // Under the finger, before anybody can have read it.
  one.click('Start');
  expect(one.opens()).toEqual([]);
  vi.advanceTimersByTime(500);
  one.click('Start');
  expect(args(one)).not.toHaveProperty('reportsTo');
});

const asDirector = (): NewPage => {
  const one = fresh();
  choose(one.page, 'Reports to', 'Nobody, as the Director');
  one.type('Message', 'Go');
  vi.advanceTimersByTime(500);
  one.click('Start');
  return one;
};
const said = (one: NewPage): string | null | undefined =>
  one.page.querySelector('.starting output')?.textContent;

test('one that is to be the Director is asked for with the stamp that was seen, and that is all', () => {
  const one = asDirector();
  expect(onScreen(one)).toContain('“boss” becomes an ordinary session');
  expect(one.page.querySelector('.quiet-runs .quiet:last-of-type .ell')?.textContent).toBe(
    'As the Director',
  );
  expect(args(one)).toMatchObject({ asDirector: { stamp: 20 } });
  expect(args(one)).not.toHaveProperty('reportsTo');
  expect(one.opens()[0]).toMatchObject({ needs: ['open-director'] });
  one.begins(String(one.opens()[0]?.id), 'new');
  expect(changes(one)).toEqual([]);
  expect(one.parts.fresh.under.now()).toBeNull();
});

test.each([
  ['other', 'It is “other” now'],
  [null, 'There is none now'],
])('if the Director was changed to %s since, it says so and keeps the text', (since, words) => {
  const one = asDirector();
  lists(one, madeRow('other'));
  director(one, since, 30);
  one.ends(String(one.opens()[0]?.id), 'refused', 'newer');
  expect(said(one)).toBe(
    `Not started: the Director was changed since. ${words}. Your message is still here.`,
  );
  expect(one.field('Message').value).toBe('Go');
  // Started again, it is in place of the one that was named just now.
  vi.advanceTimersByTime(500);
  one.click('Start');
  expect(args(one)).toMatchObject({ asDirector: { stamp: 30 } });
});

test('what was refused goes from the screen with another choice', () => {
  const one = asDirector();
  one.ends(String(one.opens()[0]?.id), 'refused', 'newer');
  choose(one.page, 'Reports to', 'Nobody');
  expect(said(one)).toBe('');
});

test('a Director that is changed under the finger is read first', () => {
  const one = fresh();
  lists(one, madeRow('other'));
  choose(one.page, 'Reports to', 'Nobody, as the Director');
  one.type('Message', 'Go');
  vi.advanceTimersByTime(500);
  director(one, 'other', 30);
  one.click('Start');
  expect(one.opens()).toEqual([]);
  vi.advanceTimersByTime(500);
  one.click('Start');
  expect(args(one)).toMatchObject({ asDirector: { stamp: 30 } });
});

test.each([
  ['no_manager', 'the Director or Lead that it is to report to is not there'],
  ['not_a_lead', 'only the Director and its Leads can have others report to them'],
  ['team_full', 'as many are open there as the limit allows'],
  ['wrong_agent', 'this kind of agent cannot have that role yet'],
])('a start that is refused as %s says why in words', (code, words) => {
  const one = fresh();
  choose(one.page, 'Reports to', 'Lead: lead');
  one.type('Message', 'Go');
  one.click('Start');
  one.ends(String(one.opens()[0]?.id), 'failed', code);
  expect(one.page.querySelector('.starting output')?.textContent).toBe(
    `Not started: ${words}. Your message is still here.`,
  );
});
