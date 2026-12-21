import type { FluxEvent, RateWindow, SessionAccount, TokenUsage } from '@flux/protocol';
import { rpcResults } from '@flux/protocol';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, expect, test, vi } from 'vitest';

import { createAccountUsage } from './account/create-account-usage.ts';
import { createEventLog } from './create-event-log.ts';
import { createSessionStore } from './create-session-store.ts';
import { createSpendHandlers } from './create-spend-handlers.ts';
import { openDatabase } from './open-database.ts';
import { createSpendStore } from './spend/create-spend-store.ts';

// `spend.read` and `spend.setStopLine` on a real database: turns logged at set times, readings
// filed by the account usage store, sessions placed in the tree by the session store.

// The box's zone, pinned far from UTC so a UTC midnight cannot pass for a local one; restored for
// the files after this one in the same worker. Local times, so the bounds are its own midnights.
vi.stubEnv('TZ', 'Pacific/Auckland');
afterAll(() => {
  vi.unstubAllEnvs();
});
const local = (day: number, hour: number, minute = 0): Date =>
  new Date(2026, 11, day, hour, minute);
const now = local(20, 12);

const setup = (sessions: string[]) => {
  const db = openDatabase(':memory:');
  const clock = { at: now };
  const log = createEventLog({ db, now: () => clock.at });
  const store = createSessionStore({ db, lastSeq: log.lastSeq, worktreeExists: () => true });
  for (const session of sessions) {
    store.create({
      session,
      title: `T ${session}`,
      repo: '/repos/app',
      worktree: `/w/${session}`,
      branch: session,
      base: 'abc',
      harness: 'claude',
    });
  }
  const usage = createAccountUsage(db);
  const handlers = createSpendHandlers({ spend: createSpendStore(db), sessions: store }, () => now);
  const turn = (session: string, at: Date, input: number, output = 0): void => {
    clock.at = at;
    const payload = { usage: { input, output, cacheRead: 0, cacheWrite: 0 } };
    log.append(session, { type: 'turn.ended', payload });
  };
  const read = async () => {
    const result = await handlers['spend.read']({}, {} as never);
    expect(rpcResults['spend.read'](result)).toBe(true);
    return result;
  };
  return { db, store, usage, handlers, turn, read };
};

const tokens = (input: number, output = 0): TokenUsage => ({
  input,
  output,
  cacheRead: 0,
  cacheWrite: 0,
});

test('turns sum into today and the seven days ending today, split at local midnight', async () => {
  const t = setup(['s1', 'other']);
  t.turn('s1', local(13, 23, 59), 1000); // the day before the week
  t.turn('s1', local(14, 0, 0), 100); // the week's first instant
  t.turn('s1', local(19, 23, 59), 10, 1); // yesterday's last minute
  t.turn('s1', local(20, 0, 0), 2, 3); // today's first instant
  t.turn('s1', local(20, 11), 1);
  t.turn('other', local(13, 12), 5);
  t.db.exec(
    `INSERT INTO events VALUES ('s1', 99, '${local(20, 1).toISOString()}', 'turn.ended', '{}', NULL)`,
  );
  const spend = await t.read();
  // Auckland is 13 hours ahead in December: its midnights are 11:00 the day before in UTC.
  expect(spend.since).toEqual({
    today: '2026-12-19T11:00:00.000Z',
    week: '2026-12-13T11:00:00.000Z',
  });
  const s1 = spend.unmanaged.find((s) => s.session === 's1');
  expect(s1).toMatchObject({ today: tokens(3, 3), week: tokens(113, 4) });
  expect(spend.unmanaged.find((s) => s.session === 'other')).toMatchObject({
    today: tokens(0),
    week: tokens(0),
  });
});

test('Builders fold under their Lead, the Director has its own row, the rest are Unmanaged', async () => {
  const t = setup(['dir', 'leadA', 'leadB', 'b1', 'b2', 'b3', 'flat', 'gone']);
  t.store.setChain('dir');
  t.store.setChain('leadA');
  t.store.setChain('leadB');
  t.store.setParent('leadA', 'dir');
  t.store.setParent('leadB', 'dir');
  t.store.setParent('b1', 'leadA');
  t.store.setParent('b2', 'leadA');
  t.store.setParent('b3', 'leadB');
  t.store.setArchived('gone', true);
  t.turn('dir', local(20, 9), 7);
  t.turn('leadA', local(20, 9), 1);
  t.turn('b1', local(18, 9), 5);
  t.turn('b2', local(20, 9), 20);
  t.turn('leadB', local(20, 9), 30);
  t.turn('flat', local(20, 9), 2);
  const spend = await t.read();
  expect(spend.director?.head).toMatchObject({ session: 'dir', tier: 'director', week: tokens(7) });
  expect(spend.director?.sessions).toEqual([]);
  // leadA's group holds 26 in all, leadB's 30: groups go biggest first, then each group's rows.
  expect(spend.leads.map((g) => [g.head.session, g.sessions.map((s) => s.session)])).toEqual([
    ['leadB', ['b3']],
    ['leadA', ['b2', 'b1']],
  ]);
  expect(spend.leads[1]?.head).toMatchObject({ tier: 'lead', week: tokens(1), today: tokens(1) });
  // An archived session with no tokens this week is not listed.
  expect(spend.unmanaged.map((s) => s.session)).toEqual(['flat']);
});

const alice: SessionAccount = { kind: 'oauth', email: 'alice@example.com' };
const window = (name: string, utilisation: number): RateWindow => ({
  name,
  utilisation,
  resetsAt: local(21, 0).toISOString(),
});
let seq = 0;
const reading = (session: string, at: Date, windows: RateWindow[]): FluxEvent => {
  seq += 1;
  return { seq, ts: at.toISOString(), session, type: 'rate_limit', payload: { windows } };
};

test('one account gives one row; its projection is blank until a second reading', async () => {
  const t = setup(['a1', 'a2']);
  t.usage.record('a1', alice);
  t.usage.record('a2', alice);
  t.usage.observe(reading('a1', local(20, 8), [window('five_hour', 0.2)]));
  const first = await t.read();
  expect(first.accounts).toHaveLength(1);
  expect(first.accounts[0]).toMatchObject({ account: alice });
  expect(first.accounts[0]?.windows[0]).not.toHaveProperty('projected');
  // 0.2 to 0.3 over two hours, fourteen hours to the reset from the newer reading: 0.3 + 0.7.
  t.usage.observe(reading('a2', local(20, 10), [window('five_hour', 0.3)]));
  const second = await t.read();
  expect(second.accounts).toHaveLength(1);
  expect(second.accounts[0]?.windows[0]).toMatchObject({
    utilisation: 0.3,
    readAt: local(20, 10).toISOString(),
    projected: expect.closeTo(1, 9),
  });
});

test('a new reset starts the window over at its first reading', async () => {
  const t = setup(['a1']);
  t.usage.record('a1', alice);
  t.usage.observe(reading('a1', local(20, 8), [window('seven_day', 0.5)]));
  t.usage.observe(reading('a1', local(20, 9), [window('seven_day', 0.6)]));
  const next = { ...window('seven_day', 0.01), resetsAt: local(27, 0).toISOString() };
  t.usage.observe(reading('a1', local(20, 11), [next]));
  const spend = await t.read();
  expect(spend.accounts[0]?.windows[0]).toEqual({
    ...next,
    readAt: local(20, 11).toISOString(),
  });
});

// A reading filed before the first-reading columns has none, so the next reading starts the
// window and the one after projects.
test('a reading from before the upgrade starts the window over at the next', async () => {
  const t = setup(['a1']);
  t.usage.record('a1', alice);
  const { resetsAt } = window('five_hour', 0);
  t.db
    .prepare('INSERT INTO account_usage (key, name, utilisation, resets_at) VALUES (?, ?, ?, ?)')
    .run(JSON.stringify(alice), 'five_hour', 0.1, resetsAt);
  expect((await t.read()).accounts[0]?.windows).toEqual([window('five_hour', 0.1)]);
  t.usage.observe(reading('a1', local(20, 8), [window('five_hour', 0.2)]));
  expect((await t.read()).accounts[0]?.windows[0]).not.toHaveProperty('projected');
  t.usage.observe(reading('a1', local(20, 10), [window('five_hour', 0.3)]));
  expect((await t.read()).accounts[0]?.windows[0]?.projected).toBeCloseTo(1, 9);
});

test('a fall below the first reading starts the window over, and a bad stop line reads unset', async () => {
  const t = setup(['a1']);
  t.usage.record('a1', alice);
  t.usage.observe(reading('a1', local(20, 8), [window('five_hour', 0.5)]));
  t.usage.observe(reading('a1', local(20, 9), [window('five_hour', 0.2)]));
  t.usage.observe(reading('a1', local(20, 10), [window('five_hour', 0.3)]));
  t.db.prepare('INSERT INTO spend_stop_lines VALUES (?, 7)').run(JSON.stringify(alice));
  const [row] = (await t.read()).accounts;
  expect(row).not.toHaveProperty('stopLine');
  // 0.2 to 0.3 over the hour since the fall, fourteen hours on: 0.3 + 1.4.
  expect(row?.windows[0]?.projected).toBeCloseTo(1.7, 9);
});

test('a session keeping its own readings is listed while it is live', async () => {
  const t = setup(['k1']);
  t.usage.observe(reading('k1', local(20, 8), [window('five_hour', 0.1)]));
  expect((await t.read()).accounts).toEqual([
    {
      key: 'k1',
      session: 'k1',
      windows: [{ ...window('five_hour', 0.1), readAt: local(20, 8).toISOString() }],
    },
  ]);
  t.store.setArchived('k1', true);
  expect((await t.read()).accounts).toEqual([]);
});

test('the stop line is set, read back, cleared, and refused for an unknown account', async () => {
  const t = setup(['a1']);
  t.usage.record('a1', alice);
  t.usage.observe(reading('a1', local(20, 8), [window('seven_day', 0.4)]));
  const key = JSON.stringify(alice);
  await t.handlers['spend.setStopLine']({ key, stopLine: 0.8 }, {} as never);
  expect((await t.read()).accounts[0]?.stopLine).toBe(0.8);
  await t.handlers['spend.setStopLine']({ key, stopLine: null }, {} as never);
  expect((await t.read()).accounts[0]).not.toHaveProperty('stopLine');
  const stranger = { key: JSON.stringify({ ...alice, email: 'bob@example.com' }), stopLine: 0.5 };
  const unknown = t.handlers['spend.setStopLine'](stranger, {} as never);
  await expect(unknown).rejects.toMatchObject({ code: 'not_found' });
});

// The stop line only shows (ADR 0063 § 11.3): its table is named by the schema and the spend store
// alone, and nothing outside the spend handlers calls the store or them.
test('no code path reads the stop line except the spend RPC', () => {
  const src = new URL('.', import.meta.url).pathname;
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) =>
    /(?<!\.test)\.ts$/u.test(f),
  );
  const naming = (needle: RegExp) =>
    files.filter((f) => needle.test(readFileSync(join(src, f), 'utf8'))).toSorted();
  expect(naming(/spend_stop_lines/u)).toEqual(['open-database.ts', 'spend/create-spend-store.ts']);
  expect(naming(/\bspend\.(?:accounts|turns|setStopLine)\(|createSpendHandlers\(/u)).toEqual([
    'create-settings-handlers.ts',
    'create-spend-handlers.ts',
  ]);
});
