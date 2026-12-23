import type { Ephemeral, FluxEvent, RateWindow, SessionAccount } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { createSessionStore } from '../create-session-store.ts';
import { openDatabase } from '../open-database.ts';
import { createAccountUsage } from './create-account-usage.ts';

// The account a spawn recorded and the usage every session on it reports, read back through the
// session store on a real database, as the list and the PWA get them.

const setup = (sessions: string[]) => {
  const db = openDatabase(':memory:');
  const store = createSessionStore({ db, lastSeq: () => 0, worktreeExists: () => true });
  for (const session of sessions) {
    store.create({
      session,
      title: session,
      repo: '/repos/app',
      worktree: `/w/${session}`,
      branch: session,
      base: 'abc',
      harness: 'claude',
    });
  }
  const usage = createAccountUsage(db);
  const summary = (session: string) => store.list().find((s) => s.session === session);
  return { db, store, usage, summary };
};

const alice: SessionAccount = { kind: 'oauth', email: 'alice@example.com', org: 'Example Org' };
const bob: SessionAccount = { kind: 'oauth', email: 'bob@example.com' };
const apiKey: SessionAccount = { kind: 'api_key' };

const fiveHour = (utilisation: number): RateWindow => ({
  name: 'five_hour',
  utilisation,
  resetsAt: '2026-12-05T03:00:00.000Z',
});
const weekly = (utilisation: number): RateWindow => ({
  name: 'seven_day',
  utilisation,
  resetsAt: '2026-12-09T00:00:00.000Z',
});

let seq = 0;
const rateLimit = (session: string, windows: RateWindow[]): FluxEvent => {
  seq += 1;
  return { seq, ts: '2026-12-04T20:00:00.000Z', session, type: 'rate_limit', payload: { windows } };
};

test('a session that never spawned since this shipped has neither field', () => {
  const t = setup(['s1']);
  expect(t.summary('s1')).not.toHaveProperty('account');
  expect(t.summary('s1')).not.toHaveProperty('usage');
});

test('the recorded account comes back as recorded, and null clears it', () => {
  const t = setup(['s1', 's2']);
  t.usage.record('s1', alice);
  t.usage.record('s2', apiKey);
  expect(t.summary('s1')?.account).toEqual(alice);
  expect(t.summary('s2')?.account).toEqual(apiKey);
  t.usage.record('s1', null);
  expect(t.summary('s1')).not.toHaveProperty('account');
});

test('the newest reading from any session on the account is every one of its sessions, whole', () => {
  const t = setup(['a1', 'a2', 'b1']);
  t.usage.record('a1', alice);
  t.usage.record('a2', alice);
  t.usage.record('b1', bob);
  t.usage.observe(rateLimit('a1', [fiveHour(0.4), weekly(0.1)]));
  t.usage.observe(rateLimit('b1', [fiveHour(0.9)]));
  t.usage.observe(rateLimit('a2', [fiveHour(0.42)]));
  t.usage.observe(rateLimit('a2', []));
  const expected = [fiveHour(0.42)];
  expect(t.summary('a1')?.usage).toEqual(expected);
  expect(t.summary('a2')?.usage).toEqual(expected);
  expect(t.summary('b1')?.usage).toEqual([fiveHour(0.9)]);
});

test('a session with no account, or an API key, keeps its own readings', () => {
  const t = setup(['n1', 'n2', 'k1', 'k2']);
  t.usage.record('k1', apiKey);
  t.usage.record('k2', apiKey);
  t.usage.observe(rateLimit('n1', [fiveHour(0.2)]));
  t.usage.observe(rateLimit('k1', [weekly(0.3)]));
  expect(t.summary('n1')?.usage).toEqual([fiveHour(0.2)]);
  expect(t.summary('n2')).not.toHaveProperty('usage');
  expect(t.summary('k1')?.usage).toEqual([weekly(0.3)]);
  expect(t.summary('k2')).not.toHaveProperty('usage');
});

test('a /login switch moves the session to the new account and its readings', () => {
  const t = setup(['a1', 'b1']);
  t.usage.record('a1', alice);
  t.usage.record('b1', bob);
  t.usage.observe(rateLimit('b1', [fiveHour(0.7)]));
  t.usage.observe(rateLimit('a1', [fiveHour(0.1)]));
  t.usage.record('a1', bob);
  expect(t.summary('a1')).toMatchObject({ account: bob, usage: [fiveHour(0.7)] });
});

test('other events and a gone session write nothing', () => {
  const t = setup(['s1']);
  t.usage.record('s1', alice);
  t.usage.observe({ ...rateLimit('s1', []), type: 'session.state', payload: { state: 'idle' } });
  t.usage.observe(rateLimit('gone', [fiveHour(0.5)]));
  expect(t.summary('s1')).not.toHaveProperty('usage');
  expect(t.db.prepare('SELECT COUNT(*) AS n FROM account_usage').get()).toEqual({ n: 0 });
});

test('a stored value that no longer parses reads as none rather than failing the list', () => {
  const t = setup(['s1']);
  t.db.exec("UPDATE sessions SET account = '{not json'");
  t.db.exec(
    "INSERT INTO account_usage (key, name, utilisation, resets_at) VALUES ('s1', 'five_hour', 7, '2026-12-05T03:00:00.000Z')",
  );
  expect(t.summary('s1')).not.toHaveProperty('account');
  expect(t.summary('s1')).not.toHaveProperty('usage');
});

// Connected, the reader is asked at each spawn and with each reading, since a `/login` takes effect
// inside a running agent; a change sends `session.account`, after the reading is filed.
const connected = (sessions: string[], first: SessionAccount | null) => {
  const t = setup(sessions);
  const frames: Ephemeral[] = [];
  const now = { login: first };
  t.usage.connect({ read: () => now.login, emitEphemeral: (f) => void frames.push(f) });
  return { ...t, frames, now };
};

test('a spawn records the login and says so once; an unchanged one says nothing', () => {
  const t = connected(['s1'], alice);
  t.usage.spawned('s1');
  t.usage.spawned('s1');
  expect(t.summary('s1')?.account).toEqual(alice);
  expect(t.frames).toEqual([{ type: 'session.account', session: 's1', account: alice }]);
});

// The box has one login, so the other live Claude sessions that had an account follow it; an
// archived one keeps the account it ran on, and one never read stays unread.
test('a /login seen at a reading moves every live session, the reading under the new account', () => {
  const t = connected(['a1', 'a2', 'a3', 'n1'], alice);
  for (const s of ['a1', 'a2', 'a3']) t.usage.spawned(s);
  t.store.setArchived('a3', true);
  t.usage.observe(rateLimit('a1', [fiveHour(0.91)]));
  t.now.login = bob;
  t.frames.length = 0;
  t.usage.observe(rateLimit('a1', [fiveHour(0)]));
  const shown = ['a1', 'a2', 'a3', 'n1'].map((s) => [t.summary(s)?.account, t.summary(s)?.usage]);
  expect(shown).toEqual([
    [bob, [fiveHour(0)]],
    [bob, [fiveHour(0)]],
    [alice, [fiveHour(0.91)]],
    [undefined, undefined],
  ]);
  expect(t.frames).toEqual([
    { type: 'session.account', session: 'a2', account: bob, usage: [fiveHour(0)] },
    { type: 'session.account', session: 'a1', account: bob, usage: [fiveHour(0)] },
  ]);
});

// A failure part way undoes the reading's writes and sends nothing, so the next reading or spawn
// finds the change still to make and makes it whole.
test('a failure while filing or at a spawn is logged, not thrown, and leaves nobody half moved', () => {
  const t = connected(['s1', 's2'], alice);
  t.usage.spawned('s1');
  t.usage.spawned('s2');
  t.frames.length = 0;
  // Moving s2 fails after s1 has moved.
  t.db.exec(`CREATE TRIGGER fail AFTER UPDATE OF account ON sessions WHEN NEW.session = 's2'
    BEGIN SELECT RAISE(ABORT, 'refused'); END`);
  t.now.login = bob;
  const logged = vi.spyOn(console, 'error').mockReturnValue();
  t.usage.observe(rateLimit('s1', [fiveHour(0.5)]));
  t.usage.spawned('s1');
  expect(logged).toHaveBeenCalledTimes(2);
  logged.mockRestore();
  t.db.exec('DROP TRIGGER fail');
  expect(t.summary('s1')).not.toHaveProperty('usage');
  expect([t.summary('s1')?.account, t.summary('s2')?.account]).toEqual([alice, alice]);
  expect(t.frames).toEqual([]);
});

test('a session that read before it had an account drops its own readings for the account', () => {
  const t = connected(['s1', 'a2'], null);
  t.usage.observe(rateLimit('s1', [weekly(0.5)]));
  t.now.login = alice;
  t.usage.observe(rateLimit('a2', [fiveHour(0.2)]));
  t.usage.spawned('s1');
  expect(t.summary('s1')?.usage).toEqual([fiveHour(0.2)]);
  const own = t.db.prepare("SELECT COUNT(*) AS n FROM account_usage WHERE key = 's1'").get();
  expect(own).toEqual({ n: 0 });
});

// An agent already running may answer with the old account's limits after a `/login`; the weekly
// reset is what gives the reading away.
const bobWeekly = (utilisation: number): RateWindow => ({
  ...weekly(utilisation),
  resetsAt: '2026-12-11T00:00:00.000Z',
});
const stored = (t: { db: ReturnType<typeof openDatabase> }) =>
  t.db.prepare('SELECT key, name, utilisation FROM account_usage ORDER BY key, name').all();

test('the old account’s reading after a /login is filed under neither, and the new one is restated', () => {
  const t = connected(['a1'], alice);
  t.usage.spawned('a1');
  t.usage.observe(rateLimit('a1', [fiveHour(0.91), weekly(0.8)]))();
  const before = stored(t);
  t.now.login = bob;
  t.frames.length = 0;
  const restate = t.usage.observe(rateLimit('a1', [fiveHour(0.92), weekly(0.81)]));
  expect(stored(t)).toEqual(before);
  expect(t.frames).toEqual([{ type: 'session.account', session: 'a1', account: bob }]);
  restate();
  expect(t.frames).toHaveLength(2);
  // The new account's own reading is filed, and the old one's is still told from it.
  t.usage.observe(rateLimit('a1', [fiveHour(0.1), bobWeekly(0.2)]))();
  expect(t.frames).toHaveLength(2);
  t.usage.observe(rateLimit('a1', [weekly(0.82)]))();
  expect(t.summary('a1')?.usage).toEqual([fiveHour(0.1), bobWeekly(0.2)]);
  expect(t.frames[2]).toEqual({
    type: 'session.account',
    session: 'a1',
    account: bob,
    usage: [fiveHour(0.1), bobWeekly(0.2)],
  });
});

// A reading that slips under the wrong account leaves the right one's weekly reset stored there.
test('an agent started on the account is always filed, and clears the way for the others', () => {
  const t = connected(['a1', 'a2'], alice);
  t.usage.spawned('a1');
  t.usage.observe(rateLimit('a1', [weekly(0.9)]))();
  t.now.login = bob;
  // Alice's week has rolled over, so her late reading matches nothing stored.
  t.usage.observe(rateLimit('a1', [bobWeekly(0.1)]))();
  t.now.login = alice;
  t.usage.observe(rateLimit('a1', [bobWeekly(0.2)]))();
  expect(t.summary('a1')?.usage).toEqual([weekly(0.9)]);
  t.usage.spawned('a2');
  t.usage.observe(rateLimit('a2', [bobWeekly(0.3)]))();
  expect(t.summary('a1')?.usage).toEqual([bobWeekly(0.3)]);
  t.usage.observe(rateLimit('a1', [bobWeekly(0.4)]))();
  expect(t.summary('a2')?.usage).toEqual([bobWeekly(0.4)]);
});

test('accounts that share a weekly reset both keep their readings once each has one', () => {
  const t = setup(['a1', 'b1']);
  t.usage.record('b1', bob);
  t.usage.observe(rateLimit('b1', [weekly(0.1)]));
  t.usage.record('a1', alice);
  t.db
    .prepare('INSERT INTO account_usage (key, name, utilisation, resets_at) VALUES (?, ?, ?, ?)')
    .run(JSON.stringify(alice), 'seven_day', 0.2, weekly(0).resetsAt);
  t.usage.observe(rateLimit('a1', [weekly(0.3)]));
  expect([t.summary('a1')?.usage, t.summary('b1')?.usage]).toEqual([[weekly(0.3)], [weekly(0.1)]]);
});

// Such a session's key is its own id, so its readings say nothing about which account they are of.
test('a session with no named account neither has its reading refused nor refuses another’s', () => {
  const t = setup(['n1', 'k1', 'a1']);
  t.usage.record('k1', apiKey);
  t.usage.observe(rateLimit('n1', [weekly(0.1)]));
  t.usage.record('a1', alice);
  t.usage.observe(rateLimit('a1', [weekly(0.2)]));
  t.usage.observe(rateLimit('k1', [weekly(0.3)]));
  expect(['n1', 'a1', 'k1'].map((s) => t.summary(s)?.usage)).toEqual([
    [weekly(0.1)],
    [weekly(0.2)],
    [weekly(0.3)],
  ]);
});
