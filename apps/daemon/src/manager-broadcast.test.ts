import { expect, test } from 'vitest';

import { createAskRegistry } from './create-ask-registry.ts';
import { createControlHandler } from './create-control-handler.ts';
import { createEventLog } from './create-event-log.ts';
import type { SessionRecord } from './create-session-store.ts';
import { createSessionStore } from './create-session-store.ts';
import { DaemonError } from './daemon-error.ts';
import { createCompactQueue } from './manager/create-compact-queue.ts';
import { createSessionWaits } from './manager/create-session-waits.ts';
import type { SessionSupervisor } from './supervisor-types.ts';
import { openDatabase } from './open-database.ts';

// `session.broadcast` through the real control handler: every target is a whole `session.send`,
// so the same refusals, deferral, `/clear` handling and `manager.acted` audit apply per target, and
// a refused target never stops the rest.

interface Fake {
  holding: boolean;
  operator: boolean;
  refusal: string | null;
  // A `/compact` to it meets a busy session (ADR 0056).
  busy?: boolean;
}

const base = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' } as const;

const fakeSupervisor = (
  fake: Fake,
  sends: { target: string; text: string }[],
  target: string,
): SessionSupervisor => ({
  send: (text) => {
    sends.push({ target, text });
    return Promise.resolve(sends.length);
  },
  waiting: () => {},
  interrupt: () => {},
  close: () => Promise.resolve(),
  kill: () => {},
  state: () => 'running',
  holds: () => fake.holding,
  holdsOperator: () => fake.operator,
  refusal: () => fake.refusal,
  compact: () => Promise.resolve(),
  resume: () => Promise.resolve(),
  provenance: () => [],
  interrupted: () => false,
  unconsumed: () => false,
  compacting: () => false,
  inFlight: () => ({ turn: [], queued: [] }),
  managerCompact: () =>
    fake.busy === true
      ? Promise.reject(new DaemonError('conflict', `session ${target} is busy`))
      : Promise.resolve(0),
});

// A manager `mgr`, a plain session, and workers: `c1` and `c2` opened by `mgr`, `c3` opened by
// `mgr` and archived, `o1` opened by another manager, `w1` opened by the operator.
const fleet = () => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  sessions.create({ ...base, session: 'mgr', worktree: '/w/mgr', manager: true });
  sessions.create({ ...base, session: 'mgr2', worktree: '/w/mgr2', manager: true });
  sessions.create({ ...base, session: 'plain', worktree: '/w/plain' });
  for (const [session, opener] of [
    ['c1', 'mgr'],
    ['c2', 'mgr'],
    ['c3', 'mgr'],
    ['o1', 'mgr2'],
  ] as const) {
    sessions.create({ ...base, session, worktree: `/w/${session}`, opener });
  }
  sessions.create({ ...base, session: 'w1', worktree: '/w/w1' });
  sessions.setArchived('c3', true);
  return { log, sessions };
};

const setup = () => {
  const { log, sessions } = fleet();
  const fakes = new Map<string, Fake>();
  const fake = (session: string): Fake => {
    const made = fakes.get(session) ?? { holding: false, operator: false, refusal: null };
    fakes.set(session, made);
    return made;
  };
  const sends: { target: string; text: string }[] = [];
  const emitted: { type: string; session: string; payload: unknown }[] = [];
  const cleared: string[] = [];
  const asks = createAskRegistry();
  const handle = createControlHandler({
    log,
    sessions,
    asks,
    attachments: {
      offer: () => Promise.reject(new Error('unused')),
      remove: () => Promise.resolve(),
      markSent: () => {},
    },
    supervisor: (record: SessionRecord) =>
      fakeSupervisor(fake(record.session), sends, record.session),
    emit: (e) => {
      emitted.push({ type: e.type, session: e.session, payload: e.payload });
    },
    pairingUrl: () => 'u',
    revokeDevice: () => Promise.resolve(),
    openSession: () => Promise.reject(new Error('unused')),
    archiveSession: () => Promise.resolve(),
    clearSession: (session) => {
      cleared.push(session);
      return Promise.resolve({ seq: 99 });
    },
    renameSession: () => {
      throw new Error('unused');
    },
    getAgents: () => [],
    compacts: createCompactQueue({
      waits: createSessionWaits(),
      schedule: () => ({ cancel: () => {} }),
    }),
  });
  const acted = (): string[] =>
    emitted.filter((e) => e.type === 'manager.acted').map((e) => e.session);
  return { handle, sessions, asks, fake, sends, cleared, acted };
};

test('a target list is deduplicated, drops the caller, and sends and audits each target once', async () => {
  const h = setup();
  const result = await h.handle({
    type: 'session.broadcast',
    session: 'mgr',
    text: 'status?',
    targets: ['c1', 'w1', 'c1', 'mgr'],
  });
  expect(result).toEqual({
    results: [
      { target: 'c1', outcome: 'sent', seq: 1 },
      { target: 'w1', outcome: 'sent', seq: 2 },
    ],
    sent: 2,
    held: 0,
    refused: 0,
  });
  expect(h.sends).toEqual([
    { target: 'c1', text: 'status?' },
    { target: 'w1', text: 'status?' },
  ]);
  expect(h.acted()).toEqual(['c1', 'w1']);
});

test('children: true reaches every unarchived session the caller opened, and only those', async () => {
  const h = setup();
  const result = await h.handle({
    type: 'session.broadcast',
    session: 'mgr',
    text: 'wrap up',
    children: true,
  });
  expect(result).toMatchObject({ sent: 2, held: 0, refused: 0 });
  expect(h.sends.map((s) => s.target)).toEqual(['c1', 'c2']);
  expect(h.acted()).toEqual(['c1', 'c2']);
});

test('mixed outcomes: one held, one refused on an open ask, one unknown, one archived, one sent', async () => {
  const h = setup();
  h.fake('c2').holding = true;
  h.sessions.setContext('c2', { ...h.sessions.context('c2'), tokens: 312_000, level: 'red' });
  const pending = h.asks.ask({ askId: 'a1', session: 'w1', question: 'Ship it?' }, 60_000);
  const result = await h.handle({
    type: 'session.broadcast',
    session: 'mgr',
    text: 'go',
    targets: ['c1', 'c2', 'w1', 'ghost', 'c3'],
  });
  expect(result).toMatchObject({
    results: [
      { target: 'c1', outcome: 'sent', seq: 1 },
      { target: 'c2', outcome: 'held', seq: 2, contextTokens: 312_000 },
      {
        target: 'w1',
        outcome: 'refused',
        reason: expect.stringMatching(/waiting on an answer to ask a1.*tell the operator/u),
      },
      { target: 'ghost', outcome: 'refused', reason: 'no session ghost' },
      { target: 'c3', outcome: 'refused', reason: 'session c3 is archived' },
    ],
    sent: 1,
    held: 1,
    refused: 3,
  });
  expect(h.acted()).toEqual(['c1', 'c2']);
  h.asks.close();
  await pending;
});

test('a bare /clear clears each target, and is refused where the operator has a held write', async () => {
  const h = setup();
  h.fake('c2').operator = true;
  const result = await h.handle({
    type: 'session.broadcast',
    session: 'mgr',
    text: '/clear',
    children: true,
  });
  expect(result).toMatchObject({
    results: [
      { target: 'c1', outcome: 'sent', seq: 99 },
      {
        target: 'c2',
        outcome: 'refused',
        reason: expect.stringMatching(/^operator_write_held/u),
      },
    ],
  });
  expect(h.cleared).toEqual(['c1']);
  expect(h.sends).toEqual([]);
});

test('a manager saving its own notes has every target refused with the sequence reason', async () => {
  const h = setup();
  h.fake('mgr').refusal = 'busy compacting';
  const result = await h.handle({
    type: 'session.broadcast',
    session: 'mgr',
    text: 'go',
    targets: ['c1', 'c2'],
  });
  expect(result).toMatchObject({
    results: [
      { target: 'c1', outcome: 'refused', reason: 'busy compacting' },
      { target: 'c2', outcome: 'refused', reason: 'busy compacting' },
    ],
    refused: 2,
  });
  expect(h.sends).toEqual([]);
});

test('a non-manager is rejected outright, before any target is touched', async () => {
  const h = setup();
  await expect(
    h.handle({ type: 'session.broadcast', session: 'plain', text: 'x', children: true }),
  ).rejects.toThrow(/not a manager/u);
  await expect(
    h.handle({ type: 'session.broadcast', session: 'plain', text: 'x', targets: ['c1'] }),
  ).rejects.toThrow(/not a manager/u);
  expect(h.sends).toEqual([]);
  expect(h.acted()).toEqual([]);
});

test('an empty set is refused with a reason, as is more than the cap', async () => {
  const h = setup();
  const refuse = (request: Parameters<typeof h.handle>[0], message: RegExp) =>
    expect(h.handle(request)).rejects.toMatchObject({ code: 'bad_params', message });
  await refuse(
    { type: 'session.broadcast', session: 'mgr', text: 'x', targets: [] },
    /^nothing to broadcast to: give at least one session id other than your own$/u,
  );
  await refuse(
    { type: 'session.broadcast', session: 'mgr', text: 'x', targets: ['mgr'] },
    /^nothing to broadcast to/u,
  );
  await refuse(
    { type: 'session.broadcast', session: 'mgr2', text: 'x', targets: [] },
    /^nothing to broadcast to/u,
  );
  h.sessions.setArchived('o1', true);
  await refuse(
    { type: 'session.broadcast', session: 'mgr2', text: 'x', children: true },
    /^nothing to broadcast to: none of the sessions you opened is still open \(unarchived\)$/u,
  );
  const many = Array.from({ length: 21 }, (_, i) => `s${String(i)}`);
  await refuse(
    { type: 'session.broadcast', session: 'mgr', text: 'x', targets: many },
    /^too many targets: 21, at most 20 per broadcast$/u,
  );
  expect(h.sends).toEqual([]);
});

test('exactly the cap is accepted, each target still answered on its own', async () => {
  const h = setup();
  const twenty = Array.from({ length: 20 }, (_, i) => `ghost${String(i)}`);
  const result = await h.handle({
    type: 'session.broadcast',
    session: 'mgr',
    text: 'x',
    targets: twenty,
  });
  expect(result).toMatchObject({ sent: 0, held: 0, refused: 20 });
});

test('more children than the cap is refused with a pointer to targets', async () => {
  const h = setup();
  for (const i of Array.from({ length: 19 }, (_, n) => n)) {
    const session = `k${String(i)}`;
    h.sessions.create({ ...base, session, worktree: `/w/${session}`, opener: 'mgr' });
  }
  await expect(
    h.handle({ type: 'session.broadcast', session: 'mgr', text: 'x', children: true }),
  ).rejects.toMatchObject({
    code: 'bad_params',
    message:
      'too many targets: 21, at most 20 per broadcast; list up to that many in targets instead',
  });
  expect(h.sends).toEqual([]);
});

test('a /compact to a busy target is queued and counted as held (ADR 0056)', async () => {
  const h = setup();
  h.fake('c2').busy = true;
  const result = await h.handle({
    type: 'session.broadcast',
    session: 'mgr',
    text: '/compact',
    targets: ['c1', 'c2'],
  });
  expect(result).toEqual({
    results: [
      { target: 'c1', outcome: 'sent', seq: 0 },
      { target: 'c2', outcome: 'held', queued: true },
    ],
    sent: 1,
    held: 1,
    refused: 0,
  });
  expect(h.acted()).toEqual(['c1', 'c2']);
});
