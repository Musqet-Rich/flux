import { expect, test } from 'vitest';

import { first, readAll } from '../test/test-app.ts';
import { clocks } from './clocks.ts';
import { network } from './network.ts';
import type { PageGiven } from './pretend-beside.ts';
import { pretendBeside } from './pretend-beside.ts';
import type { Draft } from './pretend-log.ts';
import { PretendLog } from './pretend-log.ts';

const lead = `${network.harbour}-lead`;
const builder = `${network.harbour}-builder`;
const own = { session: lead, term: 1 };

const report = (id: string): Draft => ({
  kind: 'report',
  session: builder,
  term: 1,
  body: { id, kind: 'done', needs: 'manager', status: 'Done.' },
});
const item = (id: string, reports: string[], what = 'wake'): Draft => ({
  kind: 'queue',
  ...own,
  body: {
    id,
    from: 'flux',
    what,
    mode: 'queue',
    status: 'given',
    reports: reports.map((one) => ({ id: one })),
  },
});
const told: Draft = {
  kind: 'msg.user',
  ...own,
  body: { id: 'wake', from: 'flux', turn: 't', text: 'Reports' },
};
const stop: Draft = {
  kind: 'command',
  body: {
    id: 'stop',
    to: lead,
    name: 'session.stop',
    args: { turn: 't' },
    by: `app:${'a'.repeat(22)}`,
    until: 5,
  },
};

const logOf = (...drafts: Draft[]): PretendLog => {
  const log = new PretendLog(network.harbour, clocks.manual(1_800_000_000_000));
  log.write(drafts);
  return log;
};
const kinds = (log: PretendLog, more: Partial<PageGiven> = {}): string[] =>
  readAll(
    pretendBeside.ofPage(log, {
      session: lead,
      entries: log.ofSession(lead),
      from: 0,
      below: Number.MAX_SAFE_INTEGER,
      seen: {},
      ...more,
    }),
  ).map(({ kind }) => kind);

test('a page has the reports beside it that its wakes name, and no others', () => {
  const read = item('read', ['two'], 'reports_read');
  const log = logOf(report('one'), report('two'), item('wake', ['one']), told, read);
  expect(kinds(log)).toEqual(['report']);
  // One that begins with the message has what the queue says of it as well.
  const message = log.ofSession(lead).filter(({ kind }) => kind === 'msg.user');
  expect(kinds(log, { entries: message })).toEqual(['queue', 'report']);
});

test('an order that is only to be known says so beside a page that begins with it, and live', () => {
  const from = `session:${builder}`;
  const body = { id: 'known', from, mode: 'queue', status: 'given', onlyToKnow: true } as const;
  const said = { id: 'known', from, turn: 't', text: 'The port is 1.' };
  const log = logOf({ kind: 'queue', ...own, body }, { kind: 'msg.user', ...own, body: said });
  const [order, message] = log.ofSession(lead);
  const page = { session: lead, entries: [message].flat() as PageGiven['entries'], seen: {} };
  const beside = pretendBeside.ofPage(log, { ...page, from: 0, below: Number.MAX_SAFE_INTEGER });
  expect(readAll(beside)).toMatchObject([{ body }]);
  const text = (order as { text: string }).text;
  expect(pretendBeside.live(log, [text])).toEqual([text]);
});

test('a Stop is beside the page of its time, and beside what is new only while it is', () => {
  const log = logOf(stop, { kind: 'command.result', body: { id: 'stop', state: 'done' } });
  // Each entry has the next number and a later stamp.
  const { log: name, seq, stamp } = first(log.all());
  expect(kinds(log)).toEqual(['command', 'command.result']);
  expect(kinds(log, { below: stamp })).toEqual([]);
  expect(kinds(log, { from: stamp + 1 })).toEqual([]);
  expect(kinds(log, { seen: { [name]: seq } })).toHaveLength(2);
  expect(kinds(log, { seen: { [name]: seq + 1 } })).toEqual([]);
});

test('live, the reports go before the wake that names them', () => {
  const log = logOf(report('one'));
  const live = pretendBeside.live(log, log.write([item('wake', ['one']), told]));
  expect(readAll(live).map(({ kind }) => kind)).toEqual(['report', 'queue', 'msg.user']);
});

test('what cannot be read goes out as it is', () => {
  expect(pretendBeside.live(logOf(), ['?'])).toEqual(['?']);
});
