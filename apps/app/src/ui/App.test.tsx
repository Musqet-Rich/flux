import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { drawPage } from '../../test/DrawPage.tsx';
import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const draw = (...page: Parameters<typeof drawPage>): string => drawPage(...page).draw();

test('text from a box is shown as text, never as part of the page', () => {
  const title = '<img src=x onerror=alert(1)>';
  const page = draw([madeRow('one', { title })], { open: idOf('one') });
  expect(page).not.toContain('<img');
  expect(page).toContain('&lt;img src=x');
});

test('a row of an unknown kind, or with an empty title, is a row like any other', () => {
  const page = draw([
    madeRow('one', { title: ' ', state: madeState({ run: 'needs_you', why: 'from_later' }) }),
    madeRow('two'),
  ]);
  expect(page).toContain('No title');
  expect(page).toContain('>two</b>');
});

test('marks the open session, and shows it with its standing and repo', () => {
  const repo = { remote: 'example.invalid/team/lantern' };
  const page = draw([madeRow('one', { repo }), madeRow('two')], { open: idOf('one') });
  expect(page.match(/aria-current="true"/gu)).toHaveLength(1);
  expect(page).toMatch(/<h2[^>]*>one<\/h2><output[^>]*>Finished<span[^>]*> · lantern/u);
  expect(draw([], { open: idOf('one') })).toContain('This session is not in your list.');
});

test('what was deleted is only under "Recently deleted", and its address says so', () => {
  const rows = [madeRow('gone', { deleted: noon })];
  const page = draw(rows, { open: idOf('gone') });
  expect(page).toMatch(/aria-expanded="false".*?Recently deleted <span>1</u);
  expect(page).toContain('This session was deleted.');
  expect(page).not.toContain('>gone<');
});

test('on a phone the screen that is not shown cannot be reached', () => {
  const rows = [madeRow('one')];
  const phone = { isPhone: true };
  expect(draw(rows, phone)).toMatch(/<main[^>]* inert/u);
  expect(draw(rows, phone)).not.toMatch(/<nav[^>]* inert/u);
  expect(draw(rows, { ...phone, open: idOf('one') })).toMatch(/<nav[^>]* inert/u);
  expect(draw(rows, { open: idOf('one') })).not.toContain('inert');
});

test('snoozed and settled ones are folded, with a count, unless the open one is there', () => {
  const settled = { place: 'settled', turn: 'turn-1' } as const;
  const rows = [madeRow('past', { place: settled }), madeRow('now')];
  expect(draw(rows)).toMatch(/aria-expanded="false".*?Settled <span>1</u);
  expect(draw(rows)).not.toContain('>past</b>');
  expect(draw(rows, { open: idOf('past') })).toContain('>past</b>');
});

test('a team is folded to a line that says who needs the operator', () => {
  const rows = [
    madeRow('boss'),
    madeRow('lead', {
      reportsTo: idOf('boss'),
      state: madeState({ run: 'needs_you' }),
      reportNeeds: 'operator',
    }),
    madeRow('builder', { reportsTo: idOf('lead'), state: madeState({ run: 'working' }) }),
  ];
  expect(draw(rows)).toContain('Team of 2, 1 working, <b class="bad">1 needs you</b>');
  expect(draw(rows)).not.toContain('>lead</b>');
  expect(draw(rows, { open: idOf('builder') })).toContain('>builder</b>');
});

test('only a session of the operator can be put away, and not the Director', () => {
  const rows = [madeRow('boss'), madeRow('lead', { reportsTo: 'director' }), madeRow('alone')];
  const page = drawPage(rows, { open: idOf('lead') });
  const withMenu = (): string[] =>
    [...page.draw().matchAll(/More for \w+/gu)].map(([label]) => label);
  // Somebody is the Director, and nobody has said who.
  expect(withMenu()).toEqual([]);
  page.seam.line.entries(madeValue(1, 'setting', { name: 'director', value: idOf('boss') }));
  expect(withMenu()).toEqual(['More for alone']);
  expect(page.draw()).toContain('Team of 1');
});

test('every button that shows only a drawing has a label', () => {
  const page = draw([madeRow('one')], { open: idOf('one'), isPhone: true });
  const buttons = [...page.matchAll(/<button[^>]*><svg.*?<\/button>/gu)].map(([text]) => text);
  const bare = buttons.filter((button) => button.replaceAll(/<[^>]*>/gu, '').trim() === '');
  expect(bare.length).toBeGreaterThan(1);
  for (const button of bare) expect(button).toMatch(/aria-label="[^"]+"/u);
});
