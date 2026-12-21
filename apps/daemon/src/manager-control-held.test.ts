import { expect, test } from 'vitest';

import { createAskRegistry } from './create-ask-registry.ts';
import { createControlHandler } from './create-control-handler.ts';
import type { EventLog } from './create-event-log.ts';
import { createEventLog } from './create-event-log.ts';
import { createHeldStore } from './create-held-store.ts';
import type { SessionRecord } from './create-session-store.ts';
import { createSessionStore } from './create-session-store.ts';
import type { SessionSupervisor } from './supervisor-types.ts';
import { pushSlots } from './push-slots.ts';
import { nudgeTexts } from './nudge-texts.ts';
import { openDatabase } from './open-database.ts';

// The manager tools and the agent's own tools while a nudge sequence runs (ADR 0042 § 20), through
// the real control handler: a held send says so with the size, only the operator can drop the
// operator's held words, a manager saving its own notes may not act on others, the agent's ask,
// notify and offer are refused in its notes turn, and a read skips the nudge and compact turns.

interface Fake {
  holding: number[];
  operator: boolean;
  refusal: string | null;
  compacts: (string | undefined)[];
  sends: unknown[][];
}

const fakeSupervisor = (fake: Fake): SessionSupervisor => ({
  send: (...args) => {
    fake.sends.push(args);
    return Promise.resolve(42);
  },
  waiting: () => {},
  interrupt: () => {},
  close: () => Promise.resolve(),
  kill: () => {},
  state: () => 'running',
  holds: (seq) => fake.holding.includes(seq),
  holdsOperator: () => fake.operator,
  refusal: () => fake.refusal,
  compact: (focus) => {
    fake.compacts.push(focus);
    return Promise.resolve();
  },
  resume: () => Promise.resolve(),
  provenance: () => [],
  interrupted: () => false,
  unconsumed: () => false,
  compacting: () => false,
  inFlight: () => ({ turn: [], queued: [] }),
  managerCompact: () => Promise.resolve(0),
});

const base = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' } as const;

// The log, but its next append throws once when `fail.next` is set, as a full disk would.
const failing = (log: EventLog) => {
  const fail = { next: false };
  const logged: EventLog = {
    ...log,
    append: (session, input) => {
      if (fail.next) {
        fail.next = false;
        throw new Error('disk full');
      }
      return log.append(session, input);
    },
  };
  return { fail, logged };
};

// `urgentSlot`: one urgent push per session (ADR 0060 § 4), so a second urgent notify is demoted.
const setup = () => {
  const clock = { now: 0 };
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  sessions.create({ ...base, session: 'mgr', worktree: '/w/mgr', manager: true });
  sessions.create({ ...base, session: 's2', worktree: '/w/s2' });
  const held = createHeldStore(db);
  const fakes = new Map<string, Fake>();
  const fake = (session: string): Fake => {
    const made = fakes.get(session) ?? {
      holding: [],
      operator: false,
      refusal: null,
      compacts: [],
      sends: [],
    };
    fakes.set(session, made);
    return made;
  };
  const cleared: string[] = [];
  const { fail, logged } = failing(log);
  const handle = createControlHandler({
    urgentSlot: pushSlots(() => clock.now, 10 * 60_000).take,
    pushSlot: pushSlots(() => clock.now, 5 * 60_000).take,
    log: logged,
    sessions,
    held,
    asks: createAskRegistry(),
    supervisor: (record: SessionRecord) => fakeSupervisor(fake(record.session)),
    emit: () => {},
    pairingUrl: () => 'u',
    revokeDevice: () => Promise.resolve(),
    openSession: () => Promise.reject(new Error('unused')),
    archiveSession: (session, by) => {
      cleared.push(`archive ${session} by ${String(by)}`);
      return Promise.resolve();
    },
    clearSession: (session, by) => {
      cleared.push(`${session} by ${String(by)}`);
      return Promise.resolve({ seq: 7 });
    },
    renameSession: (session, title) => {
      sessions.setTitle(session, title);
      return title;
    },
    getAgents: () => [],
  });
  return { log, sessions, held, fake, cleared, handle, fail, clock };
};

test('a send held behind a compaction says so, with the size that caused it', async () => {
  const h = setup();
  h.sessions.setContext('s2', { ...h.sessions.context('s2'), tokens: 312_000, level: 'red' });
  h.fake('s2').holding.push(42);
  const result = await h.handle({ type: 'session.send', session: 'mgr', target: 's2', text: 'go' });
  expect(result).toEqual({ seq: 42, deferred: 'context', contextTokens: 312_000 });
  expect(h.fake('s2').sends).toEqual([['go', [], [], null, [], { manager: 'mgr' }]]);
  h.fake('s2').holding = [];
  expect(
    await h.handle({ type: 'session.send', session: 'mgr', target: 's2', text: 'more' }),
  ).toEqual({ seq: 42 });
});

test("only the operator can drop the operator's held write: a manager's close and /clear refused", async () => {
  const h = setup();
  h.fake('s2').operator = true;
  await expect(
    h.handle({ type: 'session.update', session: 'mgr', target: 's2', archive: true }),
  ).rejects.toMatchObject({
    code: 'conflict',
    message: expect.stringMatching(/^operator_write_held/u),
  });
  await expect(
    h.handle({ type: 'session.send', session: 'mgr', target: 's2', text: '/clear' }),
  ).rejects.toMatchObject({
    code: 'conflict',
    message: expect.stringMatching(/^operator_write_held/u),
  });
  expect(h.cleared).toEqual([]);
  // With a title in the same call, the refusal comes before the rename, so nothing changes.
  h.sessions.create({ ...base, session: 's4', worktree: '/w/s4', opener: 'mgr' });
  h.fake('s4').operator = true;
  await expect(
    h.handle({ type: 'session.update', session: 'mgr', target: 's4', title: 'x', archive: true }),
  ).rejects.toMatchObject({ code: 'conflict' });
  expect(h.sessions.get('s4').title).toBe('t');
  h.fake('s2').operator = false;
  await h.handle({ type: 'session.send', session: 'mgr', target: 's2', text: '/clear' });
  await h.handle({ type: 'session.update', session: 'mgr', target: 's2', archive: true });
  // Each names the manager closing it, for the router (§ 19: no entry for itself).
  expect(h.cleared).toEqual(['s2 by mgr', 'archive s2 by mgr']);
});

test('a manager saving its own notes may not send, open or archive', async () => {
  const h = setup();
  h.fake('mgr').refusal = nudgeTexts.notNow;
  h.sessions.create({ ...base, session: 's3', worktree: '/w/s3', opener: 'mgr' });
  const refused = { code: 'conflict', message: nudgeTexts.notNow };
  await Promise.all(
    [
      { type: 'session.send', session: 'mgr', target: 's2', text: 'go' },
      { type: 'session.update', session: 'mgr', target: 's2', archive: true },
      { type: 'session.update', session: 'mgr', target: 's3', title: 'x', archive: true },
      { type: 'session.open', session: 'mgr', repo: '/r', branch: 'x', harness: 'claude' },
    ].map((request) => expect(h.handle(request as never)).rejects.toMatchObject(refused)),
  );
  // Reading and listing stay open to it, and so does a rename: only the label changes.
  await expect(h.handle({ type: 'sessions.list', session: 'mgr' })).resolves.toBeDefined();
  await expect(
    h.handle({ type: 'session.update', session: 'mgr', target: 's3', title: 'x' }),
  ).resolves.toEqual({ session: 's3', title: 'x' });
});

test("the agent's ask and notify are refused in its notes turn; flux_compact is the supervisor's", async () => {
  const h = setup();
  h.fake('s2').refusal = nudgeTexts.notNow;
  await expect(
    h.handle({ type: 'notify', session: 's2', summary: 'done', level: 'done' }),
  ).rejects.toMatchObject({ code: 'conflict', message: nudgeTexts.notNow });
  await expect(h.handle({ type: 'ask', session: 's2', question: 'ok?' })).rejects.toMatchObject({
    code: 'conflict',
  });
  expect(h.log.read('s2', 0).events).toEqual([]);
  await h.handle({ type: 'compact', session: 's2', focus: 'read .flux/state.md first' });
  expect(h.fake('s2').compacts).toEqual(['read .flux/state.md first']);
});

test('a read skips the nudge and compact turns, and its last reply is the last real one', async () => {
  const h = setup();
  const say = (type: 'msg.user' | 'msg.assistant', text: string) =>
    h.log.append('s2', { type, payload: { text } }).seq;
  say('msg.user', 'build it');
  say('msg.assistant', 'built it');
  const from = say('msg.user', nudgeTexts.nudge(320_000));
  const to = say('msg.assistant', 'notes written');
  h.held.addSkip('s2', from, to);
  const result = await h.handle({ type: 'session.read', session: 'mgr', target: 's2' });
  const { digest } = result as { digest: string };
  expect(digest).toContain('assistant: built it');
  expect(digest).not.toContain('notes written');
  expect(digest).not.toContain('Flux: your context');
  expect(digest).toContain('last assistant message (seq 2, in full):\nbuilt it');
});

test('a read shows each dropped write and who sent it, so a manager knows to send again', async () => {
  const h = setup();
  const seq = h.log.append('s2', { type: 'msg.user', payload: { text: 'go', deferred: true } }).seq;
  const dropped = { seq, by: 'manager', manager: 'mgr', reason: 'interrupt' };
  h.log.append('s2', { type: 'write.dropped', payload: dropped });
  h.log.append('s2', {
    type: 'write.dropped',
    payload: { seq: 9, by: 'operator', reason: 'clear' },
  });
  const result = await h.handle({ type: 'session.read', session: 'mgr', target: 's2' });
  const { digest } = result as { digest: string };
  expect(digest).toContain(`dropped unsent: message ${seq} from manager mgr (interrupt)`);
  expect(digest).toContain('dropped unsent: message 9 from operator (clear)');
});

// ADR 0060 § 4: `urgent` is logged on a `blocked` notify only; on any other level it is dropped.
// Urgent implies push (ADR 0061 § 1.2): a dropped or demoted one is a push request, under the
// session's plain limit.
test('a notify keeps urgent only on blocked, and only within its session’s limit', async () => {
  const h = setup();
  await h.handle({
    type: 'notify',
    session: 's2',
    summary: 'prod down',
    level: 'blocked',
    urgent: true,
  });
  await h.handle({ type: 'notify', session: 's2', summary: 'ok', level: 'done', urgent: true });
  // A second inside its session's limit is marked demoted; the plain push went to 'ok'.
  const again = { type: 'notify', session: 's2', summary: 'still down', level: 'blocked' } as const;
  await h.handle({ ...again, urgent: true });
  await h.handle(again);
  expect(h.log.read('s2', 0).events.map((e) => e.payload)).toEqual([
    { level: 'blocked', summary: 'prod down', urgent: true },
    { level: 'done', summary: 'ok', push: true },
    { level: 'blocked', summary: 'still down', demoted: true, notPushed: true },
    { level: 'blocked', summary: 'still down' },
  ]);
});

// ADR 0061 § 1.4: one plain push per session per 5 minutes, on any level; a further one is logged
// `notPushed`, and a push that fails to log gives its slot back.
test('a push request is logged push within its session’s limit, notPushed past it', async () => {
  const h = setup();
  const ask = {
    type: 'notify',
    session: 's2',
    summary: 'stuck',
    level: 'info',
    push: true,
  } as const;
  h.fail.next = true;
  await expect(h.handle(ask)).rejects.toThrow('disk full');
  await h.handle(ask);
  await h.handle({ ...ask, session: 'mgr' });
  h.clock.now = 5 * 60_000 - 1;
  await h.handle({ ...ask, level: 'blocked' });
  h.clock.now = 5 * 60_000;
  await h.handle({ ...ask, level: 'done' });
  expect(h.log.read('s2', 0).events.map((e) => e.payload)).toEqual([
    { level: 'info', summary: 'stuck', push: true },
    { level: 'blocked', summary: 'stuck', notPushed: true },
    { level: 'done', summary: 'stuck', push: true },
  ]);
  expect(h.log.read('mgr', 0).events.map((e) => e.payload)).toEqual([
    { level: 'info', summary: 'stuck', push: true },
  ]);
});

test('an urgent notify that fails to log gives its slot back, so the next one is still urgent', async () => {
  const h = setup();
  const urgent = {
    type: 'notify',
    session: 's2',
    summary: 'prod down',
    level: 'blocked',
    urgent: true,
  } as const;
  h.fail.next = true;
  await expect(h.handle(urgent)).rejects.toThrow('disk full');
  await h.handle(urgent);
  expect(h.log.read('s2', 0).events.map((e) => e.payload)).toEqual([
    { level: 'blocked', summary: 'prod down', urgent: true },
  ]);
});
