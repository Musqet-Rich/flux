// @vitest-environment happy-dom
import type { SessionRow } from '@flux/protocol';
import { act } from 'react';
import { expect, test } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { box, made } from '../../test/hand-line.ts';
import { madeReport } from '../../test/made-beside.ts';
import { idOf, madeRow, madeState } from '../../test/made-row.ts';

const turn = 't1';
const lead = `session:${idOf('lead')}`;
const rows: SessionRow[] = [
  madeRow('one', { reportsTo: idOf('lead') }),
  madeRow('lead', { title: 'Docs', reportsTo: 'director' }),
  madeRow('two', { title: 'Pictures', reportsTo: idOf('lead') }),
];

type Item = [kind: string, body: object];

const given = (id: string, text: string, more: object): Item[] => [
  ['queue', { id, mode: 'queue', status: 'given', message: null, ...more }],
  ['msg.user', { id, turn, from: 'flux', text, ...more }],
];

const openTeam = (items: Item[], beside: string[] = [], queue: object[] = []): OpenPage => {
  const one = openPage(rows, { open: idOf('one') });
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('session.page'), {
      entries: items.map(([kind, body], at) => made({ seq: at + 1, kind, body })),
      queue: queue.map((body, at) => made({ seq: at + 50, kind: 'queue', body })),
      beside,
      seen: { [`${box}.run1`]: 99 },
      older: false,
    });
  });
  return one;
};

const wake = (names: string[], text = 'Two reports.'): Item[] =>
  given('w1', text, { from: 'flux', what: 'wake', reports: names.map((id) => ({ id })) });
const asks = madeReport('r1', {
  needs: 'operator',
  kind: 'question',
  status: 'Leave **two** out?',
});
const byFlux = { code: 'service', next: 'It tries again.' };
const two = [asks, madeReport('r2', { needs: 'none', kind: 'progress', ...byFlux })];

const messages = ({ page }: OpenPage): Element => page.querySelector('.msgs') ?? page;
const fold = (one: OpenPage, name: string): HTMLElement => one.button(name);

test('a wake is one row, and draws its reports only once it is open', () => {
  const one = openTeam(wake(['r1', 'r2']), two);
  const name = 'Flux: 2 reports, 1 needs somebody. From “Pictures”';
  expect(fold(one, name).getAttribute('aria-expanded')).toBe('false');
  expect(messages(one).querySelector('.within')).toBeNull();
  expect(messages(one).textContent).not.toContain('Leave');
  one.click(name);
  expect(fold(one, name).getAttribute('aria-expanded')).toBe('true');
  const [first, second] = [...messages(one).querySelectorAll('.told')];
  expect(first?.textContent).toContain('Pictures: a question, needs you');
  // In `.ag`, or the styles of a list, a quote or a link do not hold for it.
  expect(first?.querySelector('.ag strong')?.textContent).toBe('two');
  expect(second?.textContent).toContain('Pictures: progress, needs nobody');
  expect(second?.textContent).toContain('Flux wrote this report, as the service');
  expect(second?.textContent).toMatch(/Next:.*It tries again\./u);
  // All there is to say stands in the reports.
  expect(messages(one).textContent).not.toContain('Two reports.');
  one.click(name);
  expect(messages(one).querySelector('.within')).toBeNull();
});

test('a wake that may be about members at rest has its words as well as its report', () => {
  const stopped = { needs: 'none', kind: 'stopped', code: 'stopped' };
  const one = openTeam(wake(['r1'], 'At rest, nothing asked: Words.'), [madeReport('r1', stopped)]);
  one.click('Flux: 1 report. From “Pictures”');
  expect(messages(one).textContent).toContain('Pictures: stopped, needs nobody');
  expect(messages(one).textContent).toContain('At rest, nothing asked: Words.');
});

test('a wake whose report comes later is the same row, still open, and has it then', () => {
  const one = openTeam(wake(['r1']));
  one.click('Flux: 1 report');
  expect(messages(one).textContent).toContain('Two reports.');
  one.box(() => {
    one.seam.line.entries(asks);
  });
  expect(
    fold(one, 'Flux: 1 report, 1 needs somebody. From “Pictures”').getAttribute('aria-expanded'),
  ).toBe('true');
  expect(messages(one).querySelectorAll('.told')).toHaveLength(1);
  expect(messages(one).textContent).not.toContain('Two reports.');
});

test('a report opens its session, and one that is not here leaves the words of the message', () => {
  const one = openTeam(wake(['r1', 'r5']), [asks]);
  one.click('Flux: 2 reports, at least 1 needs somebody. From “Pictures”');
  expect(messages(one).textContent).toContain('Two reports.');
  one.click('Pictures');
  expect(one.parts.navigation.now().session).toBe(idOf('two'));
});

test.each([
  ['pull_request', 'Flux: what became of a pull request'],
  ['update', 'Flux: an update is coming'],
])('what else Flux says, as a %s, is a short row with the whole text in it', (what, row) => {
  const one = openTeam(given('p1', 'All checks passed.', { from: 'flux', what }));
  expect(messages(one).textContent).not.toContain('All checks passed.');
  one.click(row);
  expect(messages(one).textContent).toContain('All checks passed.');
});

test('one that Flux says in a way this app does not know is a message from Flux', () => {
  const one = openTeam(given('p1', 'Hello.', { from: 'flux', what: 'later' }));
  expect(messages(one).querySelector('.them')?.textContent).toBe('From Flux:Hello.');
});

test('an order says who gave it, and what it says is never HTML', () => {
  const text = '<img src=x onerror=alert(1)> Take **all** of them.';
  const one = openTeam([
    ...given('o1', text, { from: lead, onlyToKnow: true }),
    ...given('o2', 'Go.', { from: `session:${idOf('unknown')}` }),
    ['msg.user', { id: 'm1', turn, from: 'operator', text: 'And mine.' }],
  ]);
  const [first, second] = [...messages(one).querySelectorAll('.them')];
  expect(first?.textContent).toContain('From the Lead Docs:Only to be known.');
  expect(first?.textContent).toContain('<img src=x onerror=alert(1)>');
  expect(messages(one).querySelector('img')).toBeNull();
  expect(first?.querySelector('.ag strong')?.textContent).toBe('all');
  expect(second?.textContent).toBe('From another session:Go.');
  // The operator's own look like no others.
  const own = [...messages(one).querySelectorAll('.me')].map(({ textContent }) => textContent);
  expect(own).toEqual(['You:And mine.Given to the agent']);
});

test('a report in its own chat stands apart from the answer, and does not repeat it', () => {
  const report = { id: 'r9', turn, kind: 'done', needs: 'manager', status: 'All is done.' };
  const one = openTeam([
    ['msg.agent', { turn, text: 'All is done.' }],
    ['report', { ...report, next: 'Merge it.' }],
  ]);
  const card = messages(one).querySelector('.told');
  expect(card?.textContent).toBe('Report: done, needs its managerNext:Merge it.');
});

test('a jump to a row that is folded opens it, and it can be closed again', () => {
  const one = openTeam(wake(['r1']), two);
  act(() => {
    one.parts.sought.to({ log: `${box}.run1`, seq: 2 });
  });
  expect(messages(one).textContent).toContain('Leave two out?');
  expect(document.activeElement?.className).toContain('found-item');
  one.click('Flux: 1 report, 1 needs somebody. From “Pictures”');
  expect(messages(one).textContent).not.toContain('Leave two out?');
});

const waits = (id: string, from: string, more: object = {}): object => ({
  id,
  from,
  mode: 'queue',
  status: 'waiting',
  message: { text: `text of ${id}` },
  ...more,
});
const listOf = ({ page }: OpenPage, name: string): Element | null =>
  page.querySelector(`ul[aria-label="${name}"]`);
const buttonsIn = (list: Element | null): string[] =>
  [...(list?.querySelectorAll('button') ?? [])].map(({ textContent }) => textContent);

test('in the queue an order says who gave it, and one only to be known stands apart', () => {
  const one = openTeam(
    [],
    [],
    [waits('q1', lead), waits('q2', lead, { onlyToKnow: true }), waits('q3', 'operator')],
  );
  const [waiting, toKnow] = [listOf(one, 'Messages that wait'), listOf(one, 'Only to be known')];
  expect(waiting?.children).toHaveLength(2);
  expect(waiting?.textContent).toContain('Waits for its turn. From the Lead “Docs”.');
  expect(toKnow?.children).toHaveLength(1);
  expect(toKnow?.textContent).toContain('Only to be known.');
  expect(toKnow?.textContent).toContain('From the Lead “Docs”.');
  expect(buttonsIn(toKnow)).toEqual(['Remove']);
  expect(buttonsIn(waiting)).toEqual(['Send now', '', 'Remove', 'Send now', '', 'Remove']);
  expect(waiting?.querySelectorAll('[aria-label="Edit"]')).toHaveLength(2);
});

test('one only to be known is no answer, so the choices of the agent stay', () => {
  const choices: Item = ['choices', { turn, options: ['Yes', 'No'] }];
  const one = openTeam([choices], [], [waits('q2', lead, { onlyToKnow: true })]);
  expect(one.button('Yes')).toBeDefined();
  const other = openTeam([choices], [], [waits('q1', lead)]);
  expect(other.page.querySelector('.choices')).toBeNull();
});

test('a member that waits for its manager says so above its chat', () => {
  const state = madeState({ run: 'needs_you', why: 'question' });
  const report = { reportKind: 'blocked', reportNeeds: 'manager', reportStatus: 'No key here.' };
  const member = madeRow('one', { reportsTo: idOf('lead'), state, ...report });
  const { page } = openPage([member, ...rows.slice(1)], { open: idOf('one'), isDetails: true });
  expect(page.querySelector('.chip')?.textContent).toContain('Needs its manager');
  expect(page.querySelector('.chip')?.className).not.toContain('hot');
  expect(page.textContent).toContain('Needs its manager. No key here.');
});
