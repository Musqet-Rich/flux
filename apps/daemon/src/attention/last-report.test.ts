import type { KnownEvent } from '@flux/protocol';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { createSessionStore } from '../create-session-store.ts';
import { openDatabase } from '../open-database.ts';
import { createAttention } from './create-attention.ts';
import { lastReport } from './last-report.ts';

// Each session's last report with its kind (ADR 0046 § 2): the rule over a flux_report, the notify
// level and the ask, the summary it keeps, and the row that keeps it across a restart.

const notify = (level: 'info' | 'done' | 'blocked', summary: string): KnownEvent => ({
  session: 's1',
  seq: 4,
  ts: '2026-12-05T10:00:00.000Z',
  type: 'notify',
  payload: { level, summary },
});

const ask: KnownEvent = {
  session: 's1',
  seq: 5,
  ts: '2026-12-05T10:01:00.000Z',
  type: 'ask',
  payload: { askId: 'a1', question: 'Merge it now?\nCI is green.', timeoutAt: 'x' },
};

const long = 'x'.repeat(200);

test.each([
  ['done', 'status: PR #210 merged / needs: none / next: idle', 'done', 'PR #210 merged'],
  ['blocked', 'status: CI red / needs: a token / next: wait', 'blocked', 'CI red'],
  ['info', 'status: tests written / needs: none / next: build', 'progress', 'tests written'],
  ['info', 'Halfway there.\nMore detail below.', 'progress', 'Halfway there.'],
  ['done', `\n  ${long}`, 'done', `${'x'.repeat(117)}…`],
] as const)('a %s notify of %j is a %s report: %j', (level, summary, kind, line) => {
  expect(lastReport.of(notify(level, summary))).toEqual({ kind, summary: line });
});

// ADR 0063 § 2: a flux_report is kept whole, however long, for `flux_read` to show in full.
test.each([
  ['done', 'done'],
  ['blocked', 'blocked'],
  ['question', 'question'],
  ['progress', 'progress'],
  ['later', 'progress'],
] as const)('a %s flux_report is a %s report, kept whole', (given, kind) => {
  const status = `PR #210 merged\n${long}`;
  const event: KnownEvent = {
    session: 's1',
    seq: 7,
    ts: '2026-12-05T10:02:00.000Z',
    type: 'report',
    payload: { kind: given, status, needs: 'manager', next: 'pick the next slice' },
  };
  expect(lastReport.of(event)).toEqual({
    kind,
    summary: `${status} / needs: manager / next: pick the next slice`,
  });
});

test('an ask is a question, its first line the summary', () => {
  expect(lastReport.of(ask)).toEqual({ kind: 'question', summary: 'Merge it now?' });
});

test("a subagent's notify and any other event are no report", () => {
  const sub = { ...notify('done', 'status: a / needs: none / next: b'), parent: 'tool-1' };
  expect(lastReport.of(sub)).toBeNull();
  const state: KnownEvent = {
    session: 's1',
    seq: 6,
    ts: 'x',
    type: 'session.state',
    payload: { state: 'idle' },
  };
  expect(lastReport.of(state)).toBeNull();
});

const row = { title: 't', repo: '/r', worktree: '/w', branch: 'b', base: 'HEAD' } as const;

test('the last report is kept on the session row and survives a reopen', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'flux-last-report-')), 'flux.sqlite');
  const db = openDatabase(path);
  createSessionStore({ db, lastSeq: () => 0 }).create({ ...row, session: 's1', harness: 'claude' });
  const reports = lastReport.store(db);
  expect(reports.get('s1')).toBeNull();
  reports.fold(notify('done', 'status: shipped / needs: none / next: idle'));
  reports.fold(ask);
  db.close();
  const reopened = lastReport.store(openDatabase(path));
  expect(reopened.get('s1')).toEqual({
    kind: 'question',
    summary: 'Merge it now?',
    seq: 5,
    at: '2026-12-05T10:01:00.000Z',
  });
  expect(reopened.get('ghost')).toBeNull();
});

test('the attention tracker keeps it for every session, connected or not', () => {
  const db = openDatabase(':memory:');
  const sessions = createSessionStore({ db, lastSeq: () => 0 });
  sessions.create({ ...row, session: 's1', harness: 'pi' });
  const attention = createAttention({ db, sessions });
  attention.observe(notify('blocked', 'Stuck on the build.'));
  expect(attention.lastReports.get('s1')).toMatchObject({ kind: 'blocked', seq: 4 });
});
