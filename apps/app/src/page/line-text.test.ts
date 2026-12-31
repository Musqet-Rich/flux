import { expect, test } from 'vitest';

import { madeRow } from '../../test/made-row.ts';
import type { LineState } from '../connection/connection.ts';
import type { SessionsView } from '../connection/session-list.ts';
import { lineText } from './line-text.ts';
import { missingText } from './missing-text.ts';

const ready: LineState = { state: 'ready', box: 'b', version: '3', features: [], ahead: 0 };
const loading: SessionsView = { state: 'loading', leftOut: 0, sessions: [] };
const rows = [madeRow('one')];

test('while connecting and loading the list says so, without a banner', () => {
  expect(lineText({ state: 'connecting' }, loading)).toEqual({
    list: 'Connecting to your boxes.',
  });
  expect(lineText(ready, loading)).toEqual({ list: 'Loading your sessions.' });
  expect(lineText(ready, { state: 'ready', leftOut: 0, sessions: [] })).toEqual({
    list: 'No sessions yet.',
  });
  expect(lineText(ready, { state: 'ready', leftOut: 0, sessions: rows })).toEqual({});
});

test('away: a banner with a way to try now, and the rows stay without a word', () => {
  const away = lineText({ state: 'away' }, { state: 'catching_up', leftOut: 0, sessions: rows });
  expect(away.banner).toMatchObject({ canTry: true });
  expect(away.banner?.text).toContain('Disconnected');
  expect(away.list).toBeUndefined();
  expect(lineText({ state: 'away' }, loading).list).toContain('once a box can be reached');
});

test('what cannot be shown is said, also if it is all there is', () => {
  const view: SessionsView = { state: 'ready', leftOut: 1, sessions: rows };
  expect(lineText(ready, view).list).toBe("1 session can't be shown.");
  expect(lineText(ready, { ...view, leftOut: 2, sessions: [] }).list).toBe(
    "2 sessions can't be shown.",
  );
  expect(missingText(ready, { ...view, state: 'loading' })).toBe('Loading your sessions.');
});

test('why there is no box is said instead of trying again, and only without a line', () => {
  const trouble = { text: 'It was removed.', canTry: false };
  expect(lineText({ state: 'away' }, loading, trouble).banner).toBe(trouble);
  expect(lineText({ state: 'connecting' }, loading, trouble).banner).toBe(trouble);
  expect(lineText(ready, loading, trouble).banner).toBeUndefined();
  expect(lineText({ state: 'closed' }, loading, trouble).banner?.text).toContain('Reload');
});

test('refused: names the version and what to do', () => {
  const refused = { state: 'refused', version: '3.0.0-rc.2' } as const;
  const { banner } = lineText({ ...refused, isBoxOlder: true }, loading);
  expect(banner?.canTry).toBe(false);
  expect(banner?.text).toContain('3.0.0-rc.2');
  expect(banner?.text).toContain('Run fluxd update on that computer.');
  expect(banner?.text).toContain('set aside and not deleted');
  const other = lineText({ ...refused, isBoxOlder: false }, loading).banner?.text;
  expect(other).toContain('Reload this page');
  expect(other).not.toContain('fluxd update');
  expect(lineText({ state: 'closed' }, loading).banner?.text).toContain('Reload');
});

test('a list that failed says why, and that old rows may be old', () => {
  const failed: SessionsView = { state: 'failed', code: 'bad_answer', leftOut: 0, sessions: [] };
  expect(lineText(ready, failed).list).toContain('(bad_answer)');
  expect(lineText(ready, failed).list).not.toContain('old');
  expect(lineText(ready, { ...failed, sessions: rows }).list).toContain('may be old');
  // Without a line there is something else to say.
  expect(lineText({ state: 'away' }, { ...failed, sessions: rows }).list).toBeUndefined();
});

test('that a session is not there is said once the whole list is, and not before', () => {
  const gone = 'This session is not in your list.';
  expect(missingText(ready, { state: 'ready', leftOut: 0, sessions: rows })).toBe(gone);
  expect(missingText({ state: 'connecting' }, loading)).toBe('Connecting to your boxes.');
  expect(missingText(ready, loading)).toBe('Loading your sessions.');
  expect(missingText(ready, { state: 'catching_up', leftOut: 0, sessions: rows })).toBe(
    'Loading your sessions.',
  );
});
