import type { SessionRow } from '@flux/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { HandSeam } from '../../test/hand-seam.ts';
import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { Connection } from '../connection/connection.ts';
import { inboxPlaces } from '../list/inbox-places.ts';
import { boxClock } from '../page/box-clock.ts';
import { App } from './App.tsx';

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const none = (): undefined => undefined;

const fixed = <T,>(value: T): { now: () => T; watch: () => () => void } => ({
  now: () => value,
  watch: () => none,
});

// The page as it is first drawn, with these rows and this session open.
const draw = (
  sessions: SessionRow[],
  { open, isPhone = false }: { open?: string; isPhone?: boolean } = {},
): string => {
  const seam = new HandSeam();
  seam.leaves = 'sessions.list';
  const connection = new Connection(seam, { version: '3.0.0' });
  seam.line.hello();
  seam.line.answer(seam.line.last('sessions.list'), { sessions });
  const clock = boxClock(connection);
  const place = { session: open, isChat: open !== undefined };
  const navigation = { ...fixed(place), open: none, back: none };
  const places = inboxPlaces(connection, clock);
  const parts = { connection, clock, navigation, places, isPhone: fixed(isPhone) };
  return renderToStaticMarkup(<App parts={parts} />);
};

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
  expect(page).toMatch(/<h2[^>]*>one<\/h2><p[^>]*>Finished<span[^>]*> · lantern/u);
  expect(draw([], { open: idOf('one') })).toContain('This session is not in your list.');
});

test('what was deleted is not shown, also not by its address', () => {
  const rows = [madeRow('gone', { deleted: noon })];
  const page = draw(rows, { open: idOf('gone') });
  expect(page).toContain('No sessions yet.');
  expect(page).toContain('This session is not in your list.');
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
    madeRow('lead', { reportsTo: idOf('boss'), state: madeState({ run: 'needs_you' }) }),
    madeRow('builder', { reportsTo: idOf('lead'), state: madeState({ run: 'working' }) }),
  ];
  expect(draw(rows)).toContain('Team of 2, 1 working, <b class="bad">1 needs you</b>');
  expect(draw(rows)).not.toContain('>lead</b>');
  expect(draw(rows, { open: idOf('builder') })).toContain('>builder</b>');
});

test('only a session of the operator can be put away', () => {
  const rows = [madeRow('boss'), madeRow('lead', { reportsTo: idOf('boss') }), madeRow('alone')];
  expect(draw(rows, { open: idOf('lead') }).match(/Snooze or settle \w+/gu)).toEqual([
    'Snooze or settle alone',
  ]);
});

test('every button that shows only a drawing has a label', () => {
  const page = draw([madeRow('one')], { open: idOf('one'), isPhone: true });
  const buttons = [...page.matchAll(/<button[^>]*><svg.*?<\/button>/gu)].map(([text]) => text);
  const bare = buttons.filter((button) => button.replaceAll(/<[^>]*>/gu, '').trim() === '');
  expect(bare.length).toBeGreaterThan(1);
  for (const button of bare) expect(button).toMatch(/aria-label="[^"]+"/u);
});
