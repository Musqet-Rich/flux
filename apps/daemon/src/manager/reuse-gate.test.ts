import { expect, test } from 'vitest';

import { createControlHandler } from '../create-control-handler.ts';
import { createEventLog } from '../create-event-log.ts';
import type { Sender } from '../create-held-store.ts';
import type { SessionRecord, SessionStore } from '../create-session-store.ts';
import { createSessionStore } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import type { SessionSupervisor } from '../supervisor-types.ts';
import { openDatabase } from '../open-database.ts';

// Builder reuse (ADR 0063 § 13) through the real control handler. `steps` records, in order, every
// op the send reached (the unfinished check, the unarchive, the clear, the agent's send), so a
// refusal is seen to touch nothing and a fresh send to clear before it sends.

const base = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' } as const;

interface Setup {
  causes?: string[];
  // The revive's unarchive refuses (the cap, revive-session.ts).
  full?: boolean;
  // Leave the reuse ops out, as tests that skip them do.
  bare?: boolean;
  // Sessions with a turn in flight.
  busy?: string[];
  // Writes held for b1 while it compacts, by who sent them (ADR 0042 § 20).
  held?: Sender[];
  // Runs while the unfinished check is out.
  during?: (sessions: SessionStore) => void;
  // The clear itself fails.
  stuck?: boolean;
  // Sessions the operator holds (ADR 0042 § 5).
  taken?: string[];
}

const supervisor =
  (steps: string[], { busy = [], held = [] }: Setup) =>
  (record: SessionRecord): SessionSupervisor =>
    ({
      state: () => (busy.includes(record.session) ? 'running' : 'idle'),
      send: (text: string) => {
        steps.push(`send ${record.session}: ${text}`);
        return Promise.resolve(9);
      },
      holds: () => false,
      holdsOperator: () => record.session === 'b1' && held.some((s) => s.kind === 'operator'),
      refusal: () => null,
    }) as unknown as SessionSupervisor;

// The reuse ops (manager-types.ts), each recording its step.
const reuseOps = (
  sessions: SessionStore,
  steps: string[],
  { causes = [], full = false, during }: Setup,
) => ({
  unfinished: (target: SessionRecord) => {
    during?.(sessions);
    steps.push(`check ${target.session}`);
    return Promise.resolve({ causes, wake: () => void steps.push(`wake ${target.session}`) });
  },
  settlePrs: (session: string) => {
    steps.push(`settle ${session}`);
    return () => void steps.push(`tell ${session}`);
  },
  unarchiveSession: (session: string) => {
    steps.push(`unarchive ${session}`);
    if (full) throw new DaemonError('conflict', 'session lead already has 8 live Builders');
    sessions.setArchived(session, false);
    return Promise.resolve();
  },
});

const holds = (taken: string[]) => ({
  kind: () => null,
  refuse: (_caller: string, target: string) => {
    if (taken.includes(target)) throw new DaemonError('conflict', 'operator_active');
  },
});

const stores = () => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  sessions.create({ ...base, session: 'mgr', worktree: '/w/mgr', manager: true });
  sessions.create({ ...base, session: 'b1', worktree: '/w/b1' });
  sessions.create({ ...base, session: 'b2', worktree: '/w/b2' });
  // `arch` is mgr's own archived Builder; `other` another manager's, `boss` a manager.
  sessions.create({ ...base, session: 'arch', worktree: '/w/arch', opener: 'mgr' });
  sessions.create({ ...base, session: 'other', worktree: '/w/other', opener: 'mgr2' });
  sessions.create({ ...base, session: 'boss', worktree: '/w/boss', opener: 'mgr', manager: true });
  for (const archived of ['arch', 'other', 'boss']) sessions.setArchived(archived, true);
  return { log, sessions };
};

const setup = (options: Setup = {}) => {
  const { bare = false, held = [], stuck = false, taken = [] } = options;
  const { log, sessions } = stores();
  const steps: string[] = [];
  const handle = createControlHandler({
    log,
    sessions,
    supervisor: supervisor(steps, options),
    emit: () => {},
    pairingUrl: () => 'u',
    revokeDevice: () => Promise.resolve(),
    openSession: () => Promise.reject(new Error('unused')),
    archiveSession: () => Promise.reject(new Error('unused')),
    clearSession: (session) => {
      steps.push(`clear ${session}`);
      if (stuck) return Promise.reject(new Error('stuck'));
      return Promise.resolve({ seq: 7 });
    },
    renameSession: () => {
      throw new Error('unused');
    },
    getAgents: () => [],
    holds: holds(taken),
    held: {
      skips: () => [],
      held: (session) =>
        session === 'b1'
          ? held.map((sender, i) => ({ seq: i + 1, sender, kind: 'write', prompt: 'p', files: [] }))
          : [],
    },
    ...(bare ? {} : reuseOps(sessions, steps, options)),
  });
  const send = (target: string, text: string, fresh?: true) =>
    handle({
      type: 'session.send',
      session: 'mgr',
      target,
      text,
      ...(fresh === undefined ? {} : { fresh }),
    });
  return { handle, send, sessions, steps };
};

test('fresh checks, clears, then sends, keeping the session', async () => {
  const { send, steps } = setup();
  await expect(send('b1', 'next task', true)).resolves.toEqual({ seq: 9, fresh: true });
  expect(steps).toEqual(['check b1', 'clear b1', 'send b1: next task']);
});

test('fresh with unfinished work is refused naming each cause, and nothing is cleared', async () => {
  const causes = ['its worktree has 2 uncommitted changes', 'it published 1 open PR: o/n#4'];
  const { send, steps } = setup({ causes });
  await expect(send('b1', 'next', true)).rejects.toMatchObject({
    code: 'conflict',
    message: expect.stringMatching(
      /^fresh refused for session b1: its worktree has 2 uncommitted changes; it published 1 open PR: o\/n#4\. Nothing was cleared\./u,
    ),
  });
  expect(steps).toEqual(['check b1', 'wake b1']);
});

test('a plain send is never refused for unfinished work and never checks it', async () => {
  const { send, steps } = setup({ causes: ['its worktree has 1 uncommitted change'] });
  await expect(send('b1', 'carry on')).resolves.toEqual({ seq: 9 });
  expect(steps).toEqual(['send b1: carry on']);
});

test('a plain send to an archived Builder revives it, with its context, then sends', async () => {
  const { send, sessions, steps } = setup({ causes: ['its worktree has 1 uncommitted change'] });
  await expect(send('arch', 'back to it')).resolves.toEqual({ seq: 9, revived: true });
  expect(steps).toEqual(['unarchive arch', 'send arch: back to it']);
  expect(sessions.get('arch').archived).toBe(false);
});

test('a fresh send to an archived Builder runs its checks, then unarchives and clears it', async () => {
  const { send, steps } = setup();
  await expect(send('arch', 'new task', true)).resolves.toEqual({
    seq: 9,
    fresh: true,
    revived: true,
  });
  expect(steps).toEqual([
    'check arch',
    'unarchive arch',
    'settle arch',
    'clear arch',
    'send arch: new task',
  ]);
});

test('a fresh send to an archived Builder with unfinished work leaves it archived', async () => {
  const { send, sessions, steps } = setup({ causes: ['it published 1 open PR: o/n#1'] });
  await expect(send('arch', 'new task', true)).rejects.toThrow(/fresh refused/u);
  expect(steps).toEqual(['check arch', 'wake arch']);
  expect(sessions.get('arch').archived).toBe(true);
});

test('a revive at the cap is refused, and nothing is sent or cleared', async () => {
  const { send, steps } = setup({ full: true });
  await expect(send('arch', 'back')).rejects.toThrow(/already has 8 live Builders/u);
  await expect(send('arch', 'back', true)).rejects.toThrow(/already has 8 live Builders/u);
  expect(steps).toEqual(['unarchive arch', 'check arch', 'unarchive arch', 'wake arch']);
});

test('a bare slash command revives nothing, and fresh with /compact is refused', async () => {
  const { send, steps } = setup();
  await expect(send('arch', '/clear')).rejects.toThrow(/archived: send it a message/u);
  await expect(send('arch', '/compact')).rejects.toThrow(/archived: send it a message/u);
  await expect(send('b1', '/compact keep the plan', true)).rejects.toThrow(/compacts nothing/u);
  expect(steps).toEqual([]);
});

test('fresh is refused while the target has a turn in flight, naming it with the rest', async () => {
  const { send, steps } = setup({
    busy: ['b1'],
    causes: ['its worktree has 1 uncommitted change'],
  });
  await expect(send('b1', 'next', true)).rejects.toThrow(
    /^fresh refused for session b1: it is running; its worktree has 1 uncommitted change\./u,
  );
  await expect(send('b1', 'carry on')).resolves.toEqual({ seq: 9 });
  expect(steps).toEqual(['check b1', 'wake b1', 'send b1: carry on']);
});

test('a send revives only an archived Builder of the caller’s own', async () => {
  const { send, sessions, steps } = setup();
  const refusals = ['other', 'boss'].map(async (target) => {
    await expect(send(target, 'back')).rejects.toThrow(
      /revives only an archived Builder of your own/u,
    );
    await expect(send(target, 'back', true)).rejects.toThrow(/revives only an archived Builder/u);
  });
  await Promise.all(refusals);
  expect([sessions.get('other').archived, sessions.get('boss').archived]).toEqual([true, true]);
  expect(steps).toEqual([]);
});

test('a fresh /clear clears once and sends nothing', async () => {
  const { send, steps } = setup();
  await expect(send('b1', '/clear', true)).resolves.toEqual({ seq: 7, fresh: true });
  expect(steps).toEqual(['check b1', 'clear b1']);
});

test('without the reuse ops an archived target is refused and fresh is never unchecked', async () => {
  const { send, steps } = setup({ bare: true });
  await expect(send('arch', 'x')).rejects.toThrow(/session arch is archived/u);
  await expect(send('b1', 'x', true)).rejects.toThrow(/cannot check its unfinished work/u);
  expect(steps).toEqual([]);
});

test('a fresh broadcast clears each target it may, and refuses the rest alone', async () => {
  const { handle, steps } = setup();
  const result = await handle({
    type: 'session.broadcast',
    session: 'mgr',
    text: 'go',
    targets: ['b1', 'arch'],
    fresh: true,
  });
  expect(result).toMatchObject({
    results: [
      { target: 'b1', outcome: 'sent', fresh: true },
      { target: 'arch', outcome: 'sent', fresh: true, revived: true },
    ],
  });
  expect(steps.filter((s) => s.startsWith('clear'))).toEqual(['clear b1', 'clear arch']);
});

test('fresh names who sent each queued write its clear dropped', async () => {
  const held: Sender[] = [{ kind: 'manager', manager: 'mgr2' }, { kind: 'wake' }];
  const { send, handle } = setup({ held });
  await expect(send('b1', 'next', true)).resolves.toEqual({
    seq: 9,
    fresh: true,
    dropped: ['mgr2', 'wake'],
  });
  const result = await handle({
    type: 'session.broadcast',
    session: 'mgr',
    text: 'go',
    targets: ['b1'],
    fresh: true,
  });
  expect(result).toMatchObject({ results: [{ target: 'b1', dropped: ['mgr2', 'wake'] }] });
});

test('a Builder given work while the check waited on GitHub is not cleared', async () => {
  const busy: string[] = [];
  const { send, steps } = setup({ busy, during: () => void busy.push('b1') });
  await expect(send('b1', 'next', true)).rejects.toThrow(/it is running/u);
  expect(steps).toEqual(['check b1', 'wake b1']);
});

test('a write the operator had held while the check waited stops the clear', async () => {
  const held: Sender[] = [];
  const { send, steps } = setup({ held, during: () => void held.push({ kind: 'operator' }) });
  await expect(send('b1', 'next', true)).rejects.toMatchObject({ code: 'conflict' });
  expect(steps).toEqual(['check b1', 'wake b1']);
});

test('an archived Builder the operator reopened and set working during the check is not cleared', async () => {
  const busy: string[] = [];
  const during = (sessions: SessionStore) => {
    sessions.setArchived('arch', false);
    busy.push('arch');
  };
  const { send, steps } = setup({ busy, during });
  await expect(send('arch', 'next', true)).rejects.toThrow(/it is running/u);
  expect(steps).toEqual(['check arch', 'wake arch']);
});

const archiveB1 = (sessions: SessionStore): void => {
  sessions.setParent('b1', 'mgr');
  sessions.setArchived('b1', true);
};

test('a Builder archived during the check is revived before it is cleared', async () => {
  const { send, steps } = setup({ during: archiveB1 });
  await expect(send('b1', 'next', true)).resolves.toMatchObject({ fresh: true, revived: true });
  expect(steps).toEqual(['check b1', 'unarchive b1', 'settle b1', 'clear b1', 'send b1: next']);
});

test('a Builder the operator took up during the check is not cleared', async () => {
  const taken: string[] = [];
  const { send, steps } = setup({ taken, during: () => void taken.push('b1') });
  await expect(send('b1', 'next', true)).rejects.toThrow('operator_active');
  expect(steps).toEqual(['check b1', 'wake b1']);
});

test('a clear that fails tells the Builder the news the check held back', async () => {
  const { send, steps } = setup({ stuck: true });
  await expect(send('b1', 'next', true)).rejects.toThrow('stuck');
  expect(steps).toEqual(['check b1', 'clear b1', 'wake b1']);
});

test('a revived Builder whose clear fails is told what was logged at its revive', async () => {
  const { send, steps } = setup({ stuck: true });
  await expect(send('arch', 'next', true)).rejects.toThrow('stuck');
  expect(steps.slice(-3)).toEqual(['clear arch', 'tell arch', 'wake arch']);
});

const moveB1 = (sessions: SessionStore): void => {
  sessions.setChain('mgr');
  sessions.setParent('mgr', 'boss');
  sessions.setParent('b1', 'other');
};

test('a Builder moved out of the caller’s reach during the check is not cleared', async () => {
  const { send, steps } = setup({ during: moveB1 });
  await expect(send('b1', 'next', true)).rejects.toThrow(/outside your reach/u);
  expect(steps).toEqual(['check b1', 'wake b1']);
});
