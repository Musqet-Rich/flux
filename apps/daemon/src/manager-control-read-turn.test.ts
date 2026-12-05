import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { createAskRegistry } from './create-ask-registry.ts';
import { createControlHandler } from './create-control-handler.ts';
import type { EventLog } from './create-event-log.ts';
import { createEventLog } from './create-event-log.ts';
import type { HeldStore } from './create-held-store.ts';
import { createHeldStore } from './create-held-store.ts';
import { createSessionStore } from './create-session-store.ts';
import type { InFlight, SessionSupervisor } from './supervisor-types.ts';
import { nudgeTexts } from './nudge-texts.ts';
import { openDatabase } from './open-database.ts';

// A read taken just after a send shows the turn in flight (ADR 0046), through the real control
// handler. The field report: right after flux_session_send, flux_session_read said "(no recent
// activity)" and showed the previous answer while the worker was on the new message. The send was
// held while the worker saved its notes and compacted (ADR 0042 § 20); the notes turn's rows filled
// the digest's 40-row window and are skipped, so the held write fell out of the window behind
// them, and nothing said the session was running or what it was on.

const start = Date.parse('2026-12-05T10:00:00.000Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(start);
});

afterEach(() => {
  vi.useRealTimers();
});

const base = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' } as const;

// The worker is mid-sequence: a manager's write is logged `deferred` and held, as the real
// supervisor's send does when its nudge sequence holds it.
const fakeSupervisor = (log: EventLog, held: HeldStore, inFlight: InFlight): SessionSupervisor => ({
  send: (text, _refs, _ids, _reply, _files, from) => {
    const { seq } = log.append('s2', { type: 'msg.user', payload: { text, deferred: true } });
    const sender = { kind: 'manager' as const, manager: (from as { manager: string }).manager };
    held.hold('s2', { seq, sender, kind: 'write', prompt: text, files: [] });
    return Promise.resolve(seq);
  },
  waiting: () => {},
  interrupt: () => {},
  close: () => Promise.resolve(),
  kill: () => {},
  state: () => 'running',
  holds: (seq) => held.held('s2').some((w) => w.seq === seq),
  holdsOperator: () => false,
  refusal: () => null,
  compact: () => Promise.resolve(),
  resume: () => Promise.resolve(),
  provenance: () => [],
  unconsumed: () => false,
  inFlight: () => inFlight,
  managerCompact: () => Promise.resolve(0),
});

const setup = () => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  sessions.create({ ...base, session: 'mgr', worktree: '/w/mgr', manager: true });
  sessions.create({ ...base, session: 's2', worktree: '/w/s2' });
  const held = createHeldStore(db);
  const inFlight: InFlight = { turn: [], queued: [] };
  const supervisor = fakeSupervisor(log, held, inFlight);
  const handle = createControlHandler({
    log,
    sessions,
    held,
    asks: createAskRegistry(),
    attachments: {
      offer: () => Promise.reject(new Error('unused')),
      remove: () => Promise.resolve(),
      markSent: () => {},
    },
    supervisor: () => supervisor,
    emit: () => {},
    pairingUrl: () => 'u',
    revokeDevice: () => Promise.resolve(),
    openSession: () => Promise.reject(new Error('unused')),
    archiveSession: () => Promise.resolve(),
    clearSession: () => Promise.resolve({ seq: 0 }),
    getAgents: () => [],
  });
  const say = (type: 'msg.user' | 'msg.assistant', text: string): number =>
    log.append('s2', { type, payload: { text } }).seq;
  const read = async () =>
    (await handle({ type: 'session.read', session: 'mgr', target: 's2' })) as {
      digest: string;
      state: string;
      pending: unknown[];
    };
  return { log, sessions, held, inFlight, handle, say, read };
};

// The notes turn: its nudge, more tool rows than the digest's window, its reply, then the
// compaction's `/compact`, all one skipped range once the step is recorded.
const notesTurn = (h: ReturnType<typeof setup>): { from: number; compact: number } => {
  const from = h.say('msg.user', nudgeTexts.nudge(320_000));
  for (const n of Array.from({ length: 30 }, (_, i) => i)) {
    const summary = `write notes ${String(n)}`;
    h.log.append('s2', {
      type: 'tool.start',
      payload: { toolId: String(n), name: 'Edit', input: {}, summary },
    });
    h.log.append('s2', { type: 'tool.end', payload: { toolId: String(n), ok: true, summary } });
  }
  h.say('msg.assistant', 'notes written');
  const compact = h.say('msg.user', `/compact ${nudgeTexts.defaultFocus}`);
  h.held.addSkip('s2', from, compact);
  return { from, compact };
};

test('the reported read: a held send, then delivered, shows what the worker is on', async () => {
  const h = setup();
  h.say('msg.user', 'build it');
  h.say('msg.assistant', 'built it');
  h.sessions.setState('s2', 'running');
  const sent = await h.handle({ type: 'session.send', session: 'mgr', target: 's2', text: 'go' });
  const { seq } = sent as { seq: number };
  const { compact } = notesTurn(h);
  h.inFlight.turn = [{ seq: compact, source: 'self' }];
  const held = await h.read();
  expect(held.digest).not.toContain('no recent activity');
  expect(held.digest).toMatch(
    new RegExp(
      `^state: running, on message ${String(compact)} from flux, delivered 0s ago\\n`,
      'u',
    ),
  );
  expect(held.digest).toContain(`held while it compacts: message ${String(seq)} from manager mgr`);
  expect(held.digest).toContain('(no new activity; the session is running)');
  expect(held.pending).toEqual([{ seq, from: 'manager:mgr', why: 'held' }]);
  expect(held.state).toBe('running');

  // The compaction ends; two minutes on, the held write goes out as the turn's own.
  vi.setSystemTime(start + 120_000);
  h.held.unhold('s2', seq);
  const payload = { provenance: ['manager:mgr'], writes: [seq] };
  h.log.append('s2', { type: 'turn.started', payload });
  h.inFlight.turn = [{ seq, source: 'manager:mgr' }];
  vi.setSystemTime(start + 125_000);
  const working = await h.read();
  expect(working.digest).toMatch(
    new RegExp(
      `^state: running, on message ${String(seq)} from manager mgr, delivered 5s ago\\n`,
      'u',
    ),
  );
  expect(working.digest).toContain(
    `last assistant message (seq 2, before the current message seq ${String(seq)}, in full):\nbuilt it`,
  );
  expect(working.pending).toEqual([]);
});

test('a held write inside a skipped range still shows as its own line; the steps do not', async () => {
  const h = setup();
  h.sessions.setState('s2', 'running');
  const from = h.say('msg.user', nudgeTexts.nudge(320_000));
  const sent = await h.handle({ type: 'session.send', session: 'mgr', target: 's2', text: 'go' });
  const to = h.say('msg.assistant', 'notes written');
  h.held.addSkip('s2', from, to);
  const { digest } = await h.read();
  expect(digest).toContain('user: go');
  expect(digest).not.toContain('notes written');
  expect(digest).not.toContain('Flux: your context');
  expect(sent).toMatchObject({ deferred: 'context' });
});

test('a write queued behind the turn is named with its sender', async () => {
  const h = setup();
  h.sessions.setState('s2', 'running');
  const on = h.say('msg.user', 'first');
  const next = h.say('msg.user', 'second');
  h.inFlight.turn = [{ seq: on, source: 'operator' }];
  h.inFlight.queued = [{ seq: next, source: 'wake' }];
  const result = await h.read();
  expect(result.digest).toContain(`on message ${String(on)} from operator, delivered 0s ago\n`);
  expect(result.digest).toContain(`queued behind the turn: message ${String(next)} from wake\n`);
  expect(result.pending).toEqual([{ seq: next, from: 'wake', why: 'queued' }]);
});

test('an idle session with nothing to show says it is idle; an answered message is not labelled', async () => {
  const h = setup();
  h.say('msg.user', 'build it');
  h.say('msg.assistant', 'built it');
  h.held.addSkip('s2', 1, 2);
  const { digest } = await h.read();
  expect(digest).toMatch(/^state: idle\n/u);
  expect(digest).toContain('(no new activity; the session is idle)');
  const answered = setup();
  answered.say('msg.user', 'build it');
  answered.say('msg.assistant', 'built it');
  expect((await answered.read()).digest).toContain('last assistant message (seq 2, in full):');
});
