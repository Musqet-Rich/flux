import { expect, test } from 'vitest';

import { createControlHandler } from './create-control-handler.ts';
import { createEventLog } from './create-event-log.ts';
import { createSessionStore } from './create-session-store.ts';
import type { SessionSupervisor } from './create-session-supervisor.ts';
import { openDatabase } from './open-database.ts';

// The handler behind the control socket, with a recording supervisor.

// A supervisor that records what it is sent.
const recording = () => {
  const sends: string[] = [];
  const supervisor: SessionSupervisor = {
    send: (text) => {
      sends.push(text);
      return Promise.resolve(1);
    },
    interrupt: () => {},
    close: () => Promise.resolve(),
    kill: () => {},
    state: () => 'running',
    holds: () => false,
    holdsOperator: () => false,
    refusal: () => null,
    toolCalled: () => ({ sinceWarning: null, overDeny: guardDue }),
    resume: () => Promise.resolve(),
    provenance: () => [],
    interrupted: () => false,
    unconsumed: () => false,
    inFlight: () => ({ turn: [], queued: [] }),
    managerCompact: () => Promise.resolve(0),
  };
  return { supervisor, sends };
};

// `gate` is the chain gate the handler's `chainOpen` reports (ADR 0042 § 1).
// What the stub supervisor's compaction guard reads: the deny mark passed, or not.
let guardDue = false;

const setup = (gate = false) => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  sessions.create({
    session: 's1',
    title: 't',
    repo: '/r',
    worktree: '/w',
    branch: 'b',
    base: 'HEAD',
    harness: 'pi',
  });
  const { supervisor, sends } = recording();
  const handle = createControlHandler({
    log,
    sessions,
    supervisor: () => supervisor,
    emit: () => {},
    pairingUrl: () => 'u',
    revokeDevice: () => Promise.resolve(),
    // The manager ops (ADR 0025) are unused by the paths under test.
    openSession: () => Promise.reject(new Error('unused')),
    archiveSession: () => Promise.resolve(),
    clearSession: () => Promise.reject(new Error('unused')),
    renameSession: () => {
      throw new Error('unused');
    },
    getAgents: () => [],
    chainOpen: () => gate,
  });
  return { handle, log, sessions, sends };
};

// ADR 0063 § 4.1: the report gate's check follows the chain gate through `chainOpen`, and only reads.
const gatedTurn = (gate: boolean) => {
  const { handle, log, sessions } = setup(gate);
  const row = { title: 't', repo: '/r', worktree: '/w', branch: 'b', base: 'HEAD' } as const;
  sessions.create({ ...row, session: 'fm', harness: 'claude', manager: true, chain: true });
  sessions.create({ ...row, session: 'cap', harness: 'claude', parent: 'fm' });
  // Logged as the operator's, but the supervisor's live provenance (the stub's, empty) decides.
  log.append('cap', { type: 'turn.started', payload: { provenance: ['operator'] } });
  return { handle, log, sessions };
};

test('stop.check blocks an unreported Builder turn while the chain gate is open', async () => {
  const { handle, log } = gatedTurn(true);
  expect(await handle({ type: 'stop.check', session: 'cap' })).toEqual({
    block: expect.stringMatching(/^Before you stop/u),
  });
  expect(log.read('cap', 0).events).toHaveLength(1);
});

test('stop.check lets the same turn stop while the chain gate is shut', async () => {
  const { handle } = gatedTurn(false);
  expect(await handle({ type: 'stop.check', session: 'cap' })).toEqual({});
});

test('stop.check lets an archived session stop', async () => {
  const { handle, sessions } = gatedTurn(true);
  sessions.setArchived('cap', true);
  expect(await handle({ type: 'stop.check', session: 'cap' })).toEqual({});
});

test('tool.check denies a due call, but allows an archived or ended session its call', async () => {
  const { handle, sessions } = gatedTurn(true);
  guardDue = true;
  const check = { type: 'tool.check', session: 'cap', tool: 'Bash' } as const;
  expect(await handle(check)).toEqual({ deny: expect.stringMatching(/^compaction due/u) });
  sessions.setArchived('cap', true);
  expect(await handle(check)).toEqual({});
  sessions.setArchived('cap', false);
  sessions.setState('cap', 'ended');
  expect(await handle(check)).toEqual({});
  guardDue = false;
});

test("the PR tools' verbs are not this handler's: attach-control.ts sends them elsewhere", async () => {
  const { handle } = setup();
  await expect(
    handle({ type: 'pr.status', session: 's1', repo: 'o/r', number: 7 }),
  ).rejects.toThrow('pr.status is not handled here');
});

test.each([
  { type: 'script.send', target: 's1', text: 'hi' },
  { type: 'script.wait', target: 's1', after: 0 },
  { type: 'script.sessions' },
] as const)("a script's $type is not this handler's either", async (request) => {
  const { handle } = setup();
  await expect(handle(request)).rejects.toThrow(`${request.type} is not handled here`);
});
