import { expect, test } from 'vitest';

import { createAskRegistry } from './create-ask-registry.ts';
import type { AskToolSpawns } from './create-ask-tool-spawns.ts';
import { createAskToolSpawns } from './create-ask-tool-spawns.ts';
import { createControlHandler } from './create-control-handler.ts';
import { createEventLog } from './create-event-log.ts';
import { createSessionStore } from './create-session-store.ts';
import type { SessionSupervisor } from './create-session-supervisor.ts';
import { openDatabase } from './open-database.ts';

// The handler behind the control socket, with a recording supervisor: an ask parks the session
// in waiting_user and an interrupted agent (its socket gone) releases it as aborted.

// A supervisor that records what it is sent and every waiting change.
const recording = () => {
  const waiting: boolean[] = [];
  const sends: string[] = [];
  const supervisor: SessionSupervisor = {
    send: (text) => {
      sends.push(text);
      return Promise.resolve(1);
    },
    waiting: (on) => {
      waiting.push(on);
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
  return { supervisor, waiting, sends };
};

// `gate` is the chain gate the handler's `chainOpen` reports (ADR 0042 § 1).
// What the stub supervisor's compaction guard reads: the deny mark passed, or not.
let guardDue = false;

const setup = (gate = false, askTool?: AskToolSpawns) => {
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
  const { supervisor, waiting, sends } = recording();
  const asks = createAskRegistry();
  const handle = createControlHandler({
    log,
    sessions,
    asks,
    supervisor: () => supervisor,
    emit: () => {},
    pairingUrl: () => 'u',
    revokeDevice: () => Promise.resolve(),
    // The manager ops (ADR 0025) are unused by the ask/compact paths under test.
    openSession: () => Promise.reject(new Error('unused')),
    archiveSession: () => Promise.resolve(),
    clearSession: () => Promise.reject(new Error('unused')),
    renameSession: () => {
      throw new Error('unused');
    },
    getAgents: () => [],
    chainOpen: () => gate,
    ...(askTool === undefined ? {} : { askWithheld: askTool.withheld }),
  });
  return { handle, log, sessions, waiting, asks, sends };
};

test('an ask whose connection drops is answered as aborted and the session stops waiting', async () => {
  const { handle, log, waiting } = setup();
  const gone = new AbortController();
  const asked = handle({ type: 'ask', session: 's1', question: 'go on?' }, gone.signal);
  gone.abort();
  expect(await asked).toEqual({ answer: '', by: 'aborted' });
  expect(waiting).toEqual([true, false]);
  const events = log.read('s1', 0).events;
  expect(events[0]?.type).toBe('ask');
  expect(events[1]).toMatchObject({
    type: 'ask.answered',
    payload: { askId: expect.any(String), answer: '', by: 'aborted' },
  });
});

// The ask-tool switch: an agent spawned without flux_ask is refused, one spawned with it keeps it
// after the switch goes off, and a respawn decides afresh.
test('flux_ask is refused for an agent spawned without it, judged by its spawn', async () => {
  let on = false;
  const spawns = createAskToolSpawns({ getAskTool: () => on });
  const { handle, asks, waiting } = setup(false, spawns);
  expect(spawns.spawned('s1', false)).toBe(false);
  await expect(handle({ type: 'ask', session: 's1', question: 'go on?' })).rejects.toMatchObject({
    code: 'bad_params',
    message: expect.stringMatching(/switched off[^]*blocked[^]*needs:/u),
  });
  expect(waiting).toEqual([]);
  on = true;
  expect(spawns.spawned('s1', false)).toBe(true);
  on = false;
  const asked = handle({ type: 'ask', session: 's1', question: 'go on?' });
  asks.answer(String(asks.openFor('s1')[0]?.askId), 'yes');
  expect(await asked).toMatchObject({ answer: 'yes' });
  // A chain manager never gets it, whatever the switch, but only the switch is recorded, so the
  // record never says "switched off" for a chain spawn.
  on = true;
  expect(spawns.spawned('s1', true)).toBe(false);
  expect(spawns.withheld('s1')).toBe(false);
  // A forgotten session (its agent closed) is withheld no longer.
  on = false;
  spawns.spawned('s1', false);
  spawns.forget('s1');
  expect(spawns.withheld('s1')).toBe(false);
});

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

test('stop.check blocks an unreported captain turn while the chain gate is open', async () => {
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
