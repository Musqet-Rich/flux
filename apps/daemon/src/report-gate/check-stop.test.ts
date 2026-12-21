import { expect, test } from 'vitest';

import type { EventInput } from '../create-event-log.ts';
import { createEventLog } from '../create-event-log.ts';
import { createSessionStore } from '../create-session-store.ts';
import { openDatabase } from '../open-database.ts';
import type { StopCheck } from './check-stop.ts';
import { checkStop } from './check-stop.ts';
import { gateVerdict } from './gate-verdict.ts';

// The gate's one fixed message.
const gateMessage = String(gateVerdict({ reports: 0 }).block);

// The daemon's half of the report gate (ADR 0063 § 4.1) over a real log and store: `dir` is the
// Director (top level), `lead` a Lead under it, `cap` a Builder under the Lead, `solo` outside the
// tree, `pi` a pi Builder and `orphan` a Builder whose Lead is archived.

const report = (kind: string, needs = 'none'): EventInput => ({
  type: 'report',
  payload: { kind, status: 's', needs, next: '' },
});
const notify = (level: 'info' | 'done' | 'blocked', summary: string): EventInput => ({
  type: 'notify',
  payload: { level, summary },
});
const reply = (text: string): EventInput => ({ type: 'msg.assistant', payload: { text } });

const setup = () => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const row = { title: 't', repo: '/r', worktree: '/w', branch: 'b', base: 'HEAD' } as const;
  const manager = { harness: 'claude', manager: true, chain: true } as const;
  sessions.create({ ...row, ...manager, session: 'dir' });
  sessions.create({ ...row, ...manager, session: 'lead', parent: 'dir' });
  sessions.create({ ...row, ...manager, session: 'gone', parent: 'dir' });
  sessions.create({ ...row, session: 'cap', harness: 'claude', parent: 'lead' });
  sessions.create({ ...row, session: 'orphan', harness: 'claude', parent: 'gone' });
  sessions.create({ ...row, session: 'solo', harness: 'claude' });
  sessions.create({ ...row, session: 'pi', harness: 'pi', parent: 'lead' });
  sessions.setArchived('gone', true);
  // The supervisor's live provenance of each session's running turn.
  const live = new Map<string, string[]>();
  // One turn of `session`, started by `provenance`, then `events`.
  const turn = (session: string, provenance: string[], events: EventInput[]): void => {
    log.append(session, { type: 'turn.started', payload: { provenance } });
    live.set(session, provenance);
    for (const event of events) log.append(session, event);
  };
  const fold = (session: string, source: string): void => {
    live.set(session, [...new Set(live.get(session)), source]);
  };
  // Sessions whose agent called flux_compact this turn.
  const compacting = new Set<string>();
  const compact = (session: string): void => {
    compacting.add(session);
  };
  const base = {
    log,
    sessions,
    provenance: (id: string) => [...new Set(live.get(id))],
    compacting: (id: string) => compacting.has(id),
  };
  // What the agent is told, or `pass`; the gate on, unset (its constant) or off.
  const said = (gate?: boolean) => (request: StopCheck) =>
    checkStop(gate === undefined ? base : { ...base, gate }, request).block ?? 'pass';
  return {
    log,
    sessions,
    turn,
    fold,
    compact,
    check: said(true),
    unset: said(),
    off: said(false),
  };
};

test('with the chain gate off nothing is gated; unset, the gate is on', () => {
  const { turn, unset, off } = setup();
  turn('cap', ['manager:lead'], [reply('working')]);
  expect(off({ session: 'cap' })).toBe('pass');
  expect(unset({ session: 'cap' })).toBe(gateMessage);
});

test('a managed Claude turn with no report is blocked; top-level, orphaned and pi sessions are not', () => {
  const { turn, check } = setup();
  for (const session of ['cap', 'lead', 'dir', 'solo', 'orphan', 'pi']) {
    turn(session, ['wake'], [reply('hm')]);
  }
  expect(check({ session: 'cap' })).toBe(gateMessage);
  expect(check({ session: 'lead' })).toBe(gateMessage);
  expect(['dir', 'solo', 'orphan', 'pi'].map((session) => check({ session }))).toEqual([
    'pass',
    'pass',
    'pass',
    'pass',
  ]);
});

test('the block is one fixed message naming flux_report', () => {
  const { turn, check } = setup();
  turn('cap', ['manager:lead'], [reply('Which branch?')]);
  turn('lead', ['wake'], []);
  expect(check({ session: 'cap' })).toBe(check({ session: 'lead' }));
  expect(gateMessage).toContain('flux_report');
});

test.each(['progress', 'done', 'blocked', 'question'])('a %s report passes', (kind) => {
  const { turn, check } = setup();
  turn('cap', ['manager:lead'], [report(kind), reply('Waiting on CI.')]);
  expect(check({ session: 'cap' })).toBe('pass');
});

test('the report text is never read: a needs report or a trailing question still passes', () => {
  const { turn, check } = setup();
  turn('cap', ['manager:lead'], [report('question', 'operator'), reply('Ship it?')]);
  expect(check({ session: 'cap' })).toBe('pass');
});

test('a notify still passes until flux_notify is removed, parseable or not', () => {
  const { turn, check } = setup();
  turn('cap', ['manager:lead'], [notify('info', 'still working')]);
  expect(check({ session: 'cap' })).toBe('pass');
});

test('a turn with the operator in it, or only self, is exempt; any other turn is not', () => {
  const { turn, check } = setup();
  turn('cap', ['manager:lead', 'operator'], []);
  expect(check({ session: 'cap' })).toBe('pass');
  turn('cap', ['self'], []);
  expect(check({ session: 'cap' })).toBe('pass');
  turn('cap', ['manager:lead', 'self'], []);
  expect(check({ session: 'cap' })).toBe(gateMessage);
  turn('cap', [], []);
  expect(check({ session: 'cap' })).toBe(gateMessage);
});

test("an operator's write folded into a running turn exempts it, though nothing new is logged", () => {
  const { turn, fold, check } = setup();
  turn('cap', ['manager:lead'], [reply('working')]);
  expect(check({ session: 'cap' })).toBe(gateMessage);
  fold('cap', 'operator');
  expect(check({ session: 'cap' })).toBe('pass');
});

test('a session with no turn logged passes', () => {
  const { check } = setup();
  expect(check({ session: 'cap' })).toBe('pass');
});

test('only the running turn counts: a report in an earlier turn does not pass this one', () => {
  const { turn, check } = setup();
  turn('cap', ['manager:lead'], [report('done')]);
  expect(check({ session: 'cap' })).toBe('pass');
  turn('cap', ['manager:lead'], [reply('more')]);
  expect(check({ session: 'cap' })).toBe(gateMessage);
});

test('a turn pausing to compact passes with no report', () => {
  const { turn, compact, check } = setup();
  turn('cap', ['manager:lead'], [reply('Compacting before the next item.')]);
  expect(check({ session: 'cap' })).toBe(gateMessage);
  compact('cap');
  expect(check({ session: 'cap' })).toBe('pass');
});

test('a subagent report does not pass the turn', () => {
  const { log, turn, check } = setup();
  turn('cap', ['manager:lead'], []);
  log.append('cap', { ...report('done'), parent: 'tool1' });
  log.append('cap', { ...notify('done', 'x'), parent: 'tool1' });
  expect(check({ session: 'cap' })).toBe(gateMessage);
});

test('where the session sits now decides: moved under a manager it is gated, its Lead archived it is not', () => {
  const { sessions, turn, check } = setup();
  turn('solo', ['wake'], []);
  turn('cap', ['manager:lead'], []);
  sessions.setParent('solo', 'lead');
  expect(check({ session: 'solo' })).toBe(gateMessage);
  sessions.setArchived('lead', true);
  expect(check({ session: 'cap' })).toBe('pass');
});

// ADR 0063 § 3: flux_choices and flux_push are optional. A top-level turn never needs either to
// end, and neither stands in for a managed turn's report.
test('a turn ends without flux_choices or flux_push, and neither stands in for its report', () => {
  const { turn, check } = setup();
  const extras: EventInput[] = [
    { type: 'choices', payload: { options: ['Yes', 'No'] } },
    { type: 'push', payload: { text: 'help' } },
  ];
  turn('dir', ['wake'], [...extras, reply('Which one?')]);
  expect(check({ session: 'dir' })).toBe('pass');
  turn('cap', ['manager:lead'], [...extras]);
  expect(check({ session: 'cap' })).toBe(gateMessage);
  turn('cap', ['manager:lead'], [...extras, report('done')]);
  expect(check({ session: 'cap' })).toBe('pass');
});
