import type { AgentSpec, RpcMethods, SessionSummary } from '@flux/protocol';
import { expect, test } from 'vitest';

import { createAskRegistry } from './create-ask-registry.ts';
import { createControlHandler } from './create-control-handler.ts';
import type { ControlRequest } from './create-control-socket.ts';
import { createEventLog } from './create-event-log.ts';
import { createSessionStore } from './create-session-store.ts';
import type { SessionRecord, SessionStore } from './create-session-store.ts';
import type { SessionSupervisor } from './create-session-supervisor.ts';
import { openDatabase } from './open-database.ts';

// The manager surface (ADR 0025) is driven through the real control handler, so the dispatch and
// the §5 authorisation are both exercised. The crown jewel: a non-manager caller is rejected on
// every verb — remove the `caller.manager` check in manager-control.ts and one of these goes red.

type OpenParams = RpcMethods['sessions.create']['params'];

const base = {
  title: 't',
  repo: '/r',
  worktree: '/w',
  branch: 'b',
  base: 'HEAD',
  harness: 'claude' as const,
};

const fakeSupervisor =
  (sends: { target: string; text: string }[]) =>
  (record: SessionRecord): SessionSupervisor => ({
    send: (text) => {
      sends.push({ target: record.session, text });
      return Promise.resolve(42);
    },
    waiting: () => {},
    interrupt: () => {},
    close: () => Promise.resolve(),
    kill: () => {},
    state: () => 'running',
    holds: () => false,
    holdsOperator: () => false,
    refusal: () => null,
    compact: () => Promise.resolve(),
    resume: () => Promise.resolve(),
    provenance: () => [],
    interrupted: () => false,
    unconsumed: () => false,
    compacting: () => false,
    inFlight: () => ({ turn: [], queued: [] }),
    managerCompact: (text) => {
      sends.push({ target: record.session, text: `compact:${text}` });
      return Promise.resolve(43);
    },
  });

// Creates the row as the real create op does, its opener written with it.
const fakeOpen =
  (opened: OpenParams[], sessions: SessionStore) =>
  (params: OpenParams, opener: string): Promise<SessionSummary> => {
    opened.push(params);
    const { title, branch, repo, harness } = params;
    sessions.create({ ...base, session: 'opened-1', worktree: '/w/opened-1', opener });
    return Promise.resolve({
      session: 'opened-1',
      title: title ?? branch,
      repo,
      branch,
      harness,
      state: 'idle',
      lastSeq: 0,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    });
  };

const setup = (agents: AgentSpec[] = [], chainOpen?: boolean) => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  // A manager caller, an ordinary caller, a target, and an archived session.
  sessions.create({ ...base, session: 'mgr', worktree: '/w/mgr', manager: true });
  sessions.create({ ...base, session: 'plain', worktree: '/w/plain' });
  sessions.create({ ...base, session: 's2', title: 'Worker', worktree: '/w/s2' });
  sessions.create({ ...base, session: 'arch', worktree: '/w/arch' });
  sessions.setArchived('arch', true);
  const emitted: { type: string; payload: unknown; session: string }[] = [];
  const sends: { target: string; text: string }[] = [];
  const opened: OpenParams[] = [];
  const archived: string[] = [];
  const cleared: string[] = [];
  const asks = createAskRegistry();
  const handle = createControlHandler({
    log,
    sessions,
    asks,
    supervisor: fakeSupervisor(sends),
    emit: (e) => {
      emitted.push({ type: e.type, payload: e.payload, session: e.session });
    },
    pairingUrl: () => 'u',
    revokeDevice: () => Promise.resolve(),
    openSession: fakeOpen(opened, sessions),
    archiveSession: (session) => {
      archived.push(session);
      sessions.setArchived(session, true);
      return Promise.resolve();
    },
    clearSession: (session) => {
      cleared.push(session);
      return Promise.resolve({ seq: 7 });
    },
    renameSession: () => {
      throw new Error('unused');
    },
    getAgents: () => agents,
    ...(chainOpen === undefined ? {} : { chainOpen: () => chainOpen }),
  });
  return { db, handle, log, sessions, asks, emitted, sends, opened, archived, cleared };
};

const acted = (emitted: { type: string }[]): number =>
  emitted.filter((e) => e.type === 'manager.acted').length;

// Each of the six verbs, once, built with the given caller session.
const verbs = (caller: string): ControlRequest[] => [
  { type: 'sessions.list', session: caller },
  { type: 'session.open', session: caller, repo: '/r', branch: 'x', harness: 'claude' },
  { type: 'session.send', session: caller, target: 's2', text: 'hi' },
  { type: 'session.update', session: caller, target: 's2', archive: true },
  { type: 'session.read', session: caller, target: 's2' },
  { type: 'session.answer', session: caller, target: 's2', askId: 'a1', answer: 'yes' },
];

test('a non-manager caller is rejected on every one of the six verbs', async () => {
  const { handle, emitted } = setup();
  await Promise.all(
    verbs('plain').map((request) => expect(handle(request)).rejects.toThrow(/not a manager/u)),
  );
  expect(acted(emitted)).toBe(0);
});

test('a caller the store does not know is rejected, not treated as a manager', async () => {
  const { handle } = setup();
  await expect(handle({ type: 'sessions.list', session: 'ghost' })).rejects.toThrow(/no session/u);
});

test('a manager lists the fleet without auditing anything, archived sessions marked', async () => {
  const { handle, emitted } = setup();
  const result = await handle({ type: 'sessions.list', session: 'mgr', all: true });
  const sessions = (result as { sessions: { session: string; title: string }[] }).sessions;
  expect(sessions.map((s) => s.session).toSorted()).toEqual(['arch', 'mgr', 'plain', 's2']);
  expect(sessions.find((s) => s.session === 'arch')).toMatchObject({ archived: true });
  expect(sessions.find((s) => s.session === 'plain')).not.toHaveProperty('archived');
  expect(sessions.find((s) => s.session === 's2')).toMatchObject({
    title: 'Worker',
    harness: 'claude',
  });
  expect(acted(emitted)).toBe(0);
});

test('open calls the create op and audits manager.acted open to the new session', async () => {
  const { handle, emitted, opened } = setup();
  const result = await handle({
    type: 'session.open',
    session: 'mgr',
    repo: '/r',
    branch: 'feature',
    harness: 'claude',
    title: 'Sub-task',
  });
  expect(result).toEqual({ session: 'opened-1', title: 'Sub-task', repo: '/r' });
  expect(opened).toEqual([{ repo: '/r', branch: 'feature', harness: 'claude', title: 'Sub-task' }]);
  const audit = emitted.find((e) => e.type === 'manager.acted');
  expect(audit).toMatchObject({
    session: 'opened-1',
    payload: { actor: 'mgr', action: 'open', target: 'opened-1' },
  });
});

test('open records the manager as the new session opener (ADR 0042 § 9)', async () => {
  const { handle, sessions } = setup();
  await handle({
    type: 'session.open',
    session: 'mgr',
    repo: '/r',
    branch: 'f',
    harness: 'claude',
  });
  expect(sessions.get('opened-1').opener).toBe('mgr');
  expect('opener' in sessions.get('s2')).toBe(false);
});

test('open refuses to launch a manager Agent (§6)', async () => {
  const { handle, opened, emitted } = setup([{ name: 'boss', manager: true }]);
  await expect(
    handle({
      type: 'session.open',
      session: 'mgr',
      repo: '/r',
      branch: 'x',
      harness: 'claude',
      agent: 'boss',
    }),
  ).rejects.toThrow(/cannot open another manager/u);
  expect(opened).toEqual([]);
  expect(acted(emitted)).toBe(0);
});

// ADR 0042 § 1: a `chain` caller's open is left to the tree rules at create, which let the field
// marshal open a `chain` Agent.
const chainCaller = (chainOpen: boolean) => {
  const h = setup([{ name: 'general', manager: true }], chainOpen);
  h.sessions.create({ ...base, session: 'fm', worktree: '/w/fm', manager: true, chain: true });
  const request = { repo: '/r', branch: 'x', harness: 'claude' as const, agent: 'general' };
  return {
    ...h,
    request,
    open: () => h.handle({ type: 'session.open', session: 'fm', ...request }),
  };
};

test('a chain caller’s open of a manager Agent goes on to the create op', async () => {
  const { open, opened, request } = chainCaller(true);
  await open();
  expect(opened).toEqual([request]);
});

test('with the gate off a stored chain flag does not lift the manager-opens-manager refusal', async () => {
  const { open, opened } = chainCaller(false);
  await expect(open()).rejects.toThrow(/cannot open another manager/u);
  expect(opened).toEqual([]);
});

test('send reaches the target supervisor and audits manager.acted send', async () => {
  const { handle, emitted, sends } = setup();
  const result = await handle({
    type: 'session.send',
    session: 'mgr',
    target: 's2',
    text: 'run tests',
  });
  expect(result).toEqual({ seq: 42 });
  expect(sends).toEqual([{ target: 's2', text: 'run tests' }]);
  expect(emitted.find((e) => e.type === 'manager.acted')).toMatchObject({
    session: 's2',
    payload: { actor: 'mgr', action: 'send', target: 's2', detail: 'run tests' },
  });
});

// A bare `/clear` is the clear on this path too (ADR 0034): the worker never sees the text.
test('send of a bare /clear clears the target through the shared op, audited as a send', async () => {
  const { handle, emitted, sends, cleared } = setup();
  const result = await handle({
    type: 'session.send',
    session: 'mgr',
    target: 's2',
    text: '/clear',
  });
  expect(result).toEqual({ seq: 7 });
  expect(sends).toEqual([]);
  expect(cleared).toEqual(['s2']);
  expect(emitted.find((e) => e.type === 'manager.acted')).toMatchObject({
    payload: { actor: 'mgr', action: 'send', target: 's2', detail: '/clear' },
  });
});

// The flip (ADR 0042): with the chain gate on, as by default, a plain manager is not `chain`, so
// its open sets no parent and its /clear and close are what they were.
test('with the chain gate on, a plain manager opens, clears and closes as before', async () => {
  const { handle, opened, cleared, archived, sessions } = setup([], true);
  await handle({
    type: 'session.open',
    session: 'mgr',
    repo: '/r',
    branch: 'x',
    harness: 'claude',
  });
  await handle({ type: 'session.send', session: 'mgr', target: 's2', text: '/clear' });
  await handle({ type: 'session.update', session: 'mgr', target: 's2', archive: true });
  expect(opened).toEqual([{ repo: '/r', branch: 'x', harness: 'claude' }]);
  expect([cleared, archived]).toEqual([['s2'], ['s2']]);
  expect(sessions.get('s2')).not.toHaveProperty('parent');
});

// A manager's `/compact` (ADR 0042 § 20) is the compaction step, tagged `self`, not a plain send;
// a word that only starts with it is an ordinary message.
test('send of /compact, with or without a focus, goes to the compaction step and is audited', async () => {
  const { handle, emitted, sends } = setup();
  const send = (text: string) =>
    handle({ type: 'session.send', session: 'mgr', target: 's2', text });
  expect(await send('/compact')).toEqual({ seq: 43 });
  expect(await send(' /compact keep the plan ')).toEqual({ seq: 43 });
  expect(await send('/compacted')).toEqual({ seq: 42 });
  expect(sends.map((s) => s.text)).toEqual([
    'compact:/compact',
    'compact:/compact keep the plan',
    '/compacted',
  ]);
  expect(acted(emitted)).toBe(3);
});

test("a manager's /compact is refused for a session with no /compact or one that is down", async () => {
  const { db, handle, sessions, sends, emitted } = setup();
  sessions.create({ ...base, session: 'p1', worktree: '/w/p1', harness: 'pi' });
  db.prepare("UPDATE sessions SET down = 1 WHERE session = 's2'").run();
  const send = (target: string) =>
    handle({ type: 'session.send', session: 'mgr', target, text: '/compact' });
  await expect(send('p1')).rejects.toThrow('session p1 runs pi, which has no /compact');
  await expect(send('s2')).rejects.toThrow('session s2 is down');
  expect(sends).toEqual([]);
  expect(acted(emitted)).toBe(0);
});

test('close archives the target through the shared op and audits manager.acted close', async () => {
  const { handle, emitted, archived, sessions } = setup();
  await handle({ type: 'session.update', session: 'mgr', target: 's2', archive: true });
  expect(archived).toEqual(['s2']);
  expect(sessions.get('s2').archived).toBe(true);
  expect(emitted.find((e) => e.type === 'manager.acted')).toMatchObject({
    session: 's2',
    payload: { actor: 'mgr', action: 'close', target: 's2' },
  });
});

test('read returns a digest of recent activity and audits manager.acted read', async () => {
  const { handle, log, emitted } = setup();
  log.append('s2', { type: 'msg.user', payload: { text: 'do the thing' } });
  log.append('s2', { type: 'msg.assistant', payload: { text: 'on it' } });
  log.append('s2', {
    type: 'tool.start',
    payload: { toolId: 't', name: 'Bash', input: {}, summary: 'Bash: ls' },
  });
  const report = { id: 'a1', name: 'report.pdf', mime: 'application/pdf', size: 3, image: false };
  log.append('s2', { type: 'file.offered', payload: { attachment: report } });
  const result = await handle({ type: 'session.read', session: 'mgr', target: 's2' });
  const digest = (result as { digest: string }).digest;
  expect(digest).toContain('user: do the thing');
  expect(digest).toContain('assistant: on it');
  expect(digest).toContain('tool: Bash: ls');
  expect(digest).toContain('offered file: report.pdf');
  expect(emitted.find((e) => e.type === 'manager.acted')).toMatchObject({
    session: 's2',
    payload: { actor: 'mgr', action: 'read', target: 's2' },
  });
});

test('read appends the newest assistant message in full, even beyond the window', async () => {
  const { handle, log } = setup();
  const report = `Done. ${'detail '.repeat(60)}the end`;
  log.append('s2', { type: 'msg.assistant', payload: { text: `line one\n${report}` } });
  for (let i = 0; i < 5; i += 1) {
    log.append('s2', {
      type: 'tool.start',
      payload: { toolId: `t${String(i)}`, name: 'Bash', input: {}, summary: 'Bash: ls' },
    });
  }
  const result = await handle({ type: 'session.read', session: 'mgr', target: 's2', limit: 3 });
  const digest = (result as { digest: string }).digest;
  expect(digest).not.toContain('assistant: line one');
  expect(digest).toContain(`last assistant message (seq 1, in full):\nline one\n${report}`);
});

test('read shows a notify summary whole on one line, capped at 4,000 characters', async () => {
  const { handle, log } = setup();
  const long = `Health check red.\n${'detail '.repeat(40)}the end`;
  log.append('s2', { type: 'notify', payload: { level: 'blocked', summary: long } });
  const huge = 'x'.repeat(4_010);
  log.append('s2', { type: 'notify', payload: { level: 'done', summary: huge } });
  const result = await handle({ type: 'session.read', session: 'mgr', target: 's2' });
  const digest = (result as { digest: string }).digest;
  expect(digest).toContain(`notify (blocked): ${long.replace('\n', ' ')}`);
  expect(digest).toContain(`notify (done): ${'x'.repeat(4_000)}… (10 more characters)`);
});

test('read shows a flux_report whole on one line, with its kind, needs and next', async () => {
  const { handle, log } = setup();
  const status = `CI green.\n${'detail '.repeat(40)}merged`;
  const payload = { kind: 'done', status, needs: 'none', next: 'idle' };
  log.append('s2', { type: 'report', payload });
  const result = await handle({ type: 'session.read', session: 'mgr', target: 's2' });
  const digest = (result as { digest: string }).digest;
  expect(digest).toContain(
    `report (done): ${status.replace('\n', ' ')} / needs: none / next: idle`,
  );
});

// ADR 0042 § 20: a plain manager learns a session's size through its own tools.
test('list and read carry the context size, level and last compaction when known', async () => {
  const { handle, sessions, log } = setup();
  const known = {
    tokens: 312_400,
    held: null,
    level: 'red' as const,
    window: null,
    notified: 'red' as const,
    compactedAt: '2026-11-30T10:00:00.000Z',
    nudged: 'ok' as const,
    pushed: 'red' as const,
    baseline: null,
    rearm: { notified: false, nudged: false },
  };
  sessions.setContext('s2', known);
  const listed = await handle({ type: 'sessions.list', session: 'mgr', all: true });
  const rows = (listed as { sessions: { session: string }[] }).sessions;
  expect(rows.find((s) => s.session === 's2')).toMatchObject({
    contextTokens: 312_400,
    contextLevel: 'red',
    compactedAt: '2026-11-30T10:00:00.000Z',
  });
  expect(rows.find((s) => s.session === 'plain')).not.toHaveProperty('contextTokens');
  log.append('s2', { type: 'msg.user', payload: { text: 'hello' } });
  const read = await handle({ type: 'session.read', session: 'mgr', target: 's2' });
  expect(read).toMatchObject({ contextTokens: 312_400, contextLevel: 'red' });
  expect((read as { digest: string }).digest).toBe(
    'state: idle\ncontext: 312400 tokens, level red, last compacted 2026-11-30T10:00:00.000Z\nuser: hello',
  );
});

test('read with no assistant message adds no last-message section', async () => {
  const { handle, log } = setup();
  log.append('s2', { type: 'msg.user', payload: { text: 'hello' } });
  const result = await handle({ type: 'session.read', session: 'mgr', target: 's2' });
  expect((result as { digest: string }).digest).toBe('state: idle\nuser: hello');
});

test('the mutating and reading verbs reject the caller targeting itself', async () => {
  const { handle } = setup();
  await expect(
    handle({ type: 'session.send', session: 'mgr', target: 'mgr', text: 'x' }),
  ).rejects.toThrow(/cannot target its own session/u);
  await expect(
    handle({ type: 'session.update', session: 'mgr', target: 'mgr', archive: true }),
  ).rejects.toThrow(/cannot target its own session/u);
  await expect(handle({ type: 'session.read', session: 'mgr', target: 'mgr' })).rejects.toThrow(
    /cannot target its own session/u,
  );
});

test('send, close and read reject an unknown target', async () => {
  const { handle } = setup();
  await expect(
    handle({ type: 'session.send', session: 'mgr', target: 'nope', text: 'x' }),
  ).rejects.toThrow(/no session/u);
  await expect(
    handle({ type: 'session.update', session: 'mgr', target: 'nope', archive: true }),
  ).rejects.toThrow(/no session/u);
  await expect(handle({ type: 'session.read', session: 'mgr', target: 'nope' })).rejects.toThrow(
    /no session/u,
  );
});

test('send and close reject an already-archived target', async () => {
  const { handle } = setup();
  await expect(
    handle({ type: 'session.send', session: 'mgr', target: 'arch', text: 'x' }),
  ).rejects.toThrow(/archived/u);
  await expect(
    handle({ type: 'session.update', session: 'mgr', target: 'arch', archive: true }),
  ).rejects.toThrow(/already archived/u);
});
