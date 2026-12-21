import { expect, test } from 'vitest';

import type { EventInput } from '../create-event-log.ts';
import { createEventLog } from '../create-event-log.ts';
import { createSessionStore } from '../create-session-store.ts';
import { openDatabase } from '../open-database.ts';
import type { StopCheck } from './check-stop.ts';
import type { GateVerdict } from './gate-verdict.ts';
import { checkStop } from './check-stop.ts';

// The daemon's half of the report gate (ADR 0042 § 19) over a real log and store: `fm` is a
// `chain` manager, `cap` a captain under it, `solo` outside the tree and `pi` a pi captain.

const report = (needs: string): string => `status: s / needs: ${needs} / next: n`;
const notify = (level: 'info' | 'done' | 'blocked', summary: string): EventInput => ({
  type: 'notify',
  payload: { level, summary },
});
const reply = (text: string): EventInput => ({ type: 'msg.assistant', payload: { text } });

// `withheld` are the sessions spawned with the ask-tool switch off (ADR 0050).
const setup = (withheld: string[] = []) => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const row = { title: 't', repo: '/r', worktree: '/w', branch: 'b', base: 'HEAD' } as const;
  sessions.create({ ...row, session: 'fm', harness: 'claude', manager: true, chain: true });
  sessions.create({ ...row, session: 'cap', harness: 'claude', parent: 'fm' });
  sessions.create({ ...row, session: 'solo', harness: 'claude' });
  sessions.create({ ...row, session: 'pi', harness: 'pi', parent: 'fm' });
  // The supervisor's live provenance of each session's running turn.
  const live = new Map<string, string[]>();
  // One turn of `session`, started by `provenance`, then `events`.
  const turn = (session: string, provenance: string[], events: EventInput[]): void => {
    log.append(session, { type: 'turn.started', payload: { provenance } });
    live.set(session, [...provenance]);
    for (const event of events) log.append(session, event);
  };
  // A write folded into the running turn: it joins the live provenance and logs nothing.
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
    askWithheld: (id: string) => withheld.includes(id),
  };
  // The first words of what the agent is told, or `pass`; the gate on, unset (its constant) or off.
  const check = (request: StopCheck): string => said(checkStop({ ...base, gate: true }, request));
  const unset = (request: StopCheck): string => said(checkStop(base, request));
  const off = (request: StopCheck): string => said(checkStop({ ...base, gate: false }, request));
  const told = (request: StopCheck): string =>
    ({ block: 'pass', ...checkStop({ ...base, gate: true }, request) }).block;
  return { log, turn, fold, compact, check, unset, off, told };
};

const said = (verdict: GateVerdict): string =>
  ({ block: 'pass', ...verdict }).block.split(':', 1).join('');

test('with the chain gate off nothing is gated; unset, the gate is on', () => {
  const { turn, unset, off } = setup();
  turn('cap', ['manager:fm'], [reply('working')]);
  expect(off({ session: 'cap' })).toBe('pass');
  expect(unset({ session: 'cap' })).toBe('Before you stop');
});

test('a captain or manager with no report is blocked; a flat or pi session is not', () => {
  const { turn, check } = setup();
  for (const session of ['cap', 'fm', 'solo', 'pi']) turn(session, ['wake'], [reply('hm')]);
  expect(check({ session: 'cap' })).toBe('Before you stop');
  expect(check({ session: 'fm' })).toBe('Before you stop');
  expect(check({ session: 'solo' })).toBe('pass');
  expect(check({ session: 'pi' })).toBe('pass');
});

test('a turn with the operator in it, or only self, is exempt; any other turn is not', () => {
  const { turn, check } = setup();
  turn('cap', ['manager:fm', 'operator'], []);
  expect(check({ session: 'cap' })).toBe('pass');
  turn('cap', ['self'], []);
  expect(check({ session: 'cap' })).toBe('pass');
  turn('cap', ['manager:fm', 'self'], []);
  expect(check({ session: 'cap' })).toBe('Before you stop');
  turn('cap', [], []);
  expect(check({ session: 'cap' })).toBe('Before you stop');
});

test("an operator's write folded into a running turn exempts it, though nothing new is logged", () => {
  const { turn, fold, check } = setup();
  turn('cap', ['manager:fm'], [reply('working')]);
  expect(check({ session: 'cap' })).toBe('Before you stop');
  fold('cap', 'operator');
  expect(check({ session: 'cap' })).toBe('pass');
});

test('a session with no turn logged passes', () => {
  const { check } = setup();
  expect(check({ session: 'cap' })).toBe('pass');
});

test('only the running turn counts: a report in an earlier turn does not pass this one', () => {
  const { turn, check } = setup();
  turn('cap', ['manager:fm'], [notify('done', report('none'))]);
  expect(check({ session: 'cap' })).toBe('pass');
  turn('cap', ['manager:fm'], [reply('more')]);
  expect(check({ session: 'cap' })).toBe('Before you stop');
});

test('an ask in the turn passes a captain', () => {
  const { turn, check } = setup();
  const ask: EventInput = {
    type: 'ask',
    payload: { askId: 'a1', question: 'A or B?', timeoutAt: '2026-12-04T00:00:00.000Z' },
  };
  turn('cap', ['manager:fm'], [ask, reply('going with A')]);
  expect(check({ session: 'cap' })).toBe('pass');
});

test('any notify in the turn passes, sent alone or among other calls, parseable or not', () => {
  const { turn, check } = setup();
  turn('cap', ['manager:fm'], [notify('info', report('none')), reply('Waiting on CI.')]);
  expect(check({ session: 'cap' })).toBe('pass');
  turn('fm', ['wake'], [reply('Checking.'), notify('info', 'status: x | needs: none | next: y')]);
  expect(check({ session: 'fm', tail: 'Done for now.' })).toBe('pass');
});

test('a turn pausing to compact passes with no notify', () => {
  const { turn, compact, check } = setup();
  turn('cap', ['manager:fm'], [reply('Compacting before the next item.')]);
  expect(check({ session: 'cap' })).toBe('Before you stop');
  compact('cap');
  expect(check({ session: 'cap' })).toBe('pass');
});

test('the text after the last notify decides a trailing question', () => {
  const { turn, check } = setup();
  turn('fm', ['wake'], [reply('Ship it?'), notify('info', report('none')), reply('Waiting.')]);
  expect(check({ session: 'fm' })).toBe('pass');
  turn('fm', ['wake'], [notify('info', report('none')), reply('All green.\nShip it?')]);
  expect(check({ session: 'fm' })).toBe('You ended on a question. Put it in needs');
});

test("the hook's last message stands in when no text is logged yet for the turn", () => {
  const { turn, told } = setup();
  turn('fm', ['wake'], []);
  expect(told({ session: 'fm', tail: 'Which one?' })).toContain('Put any question you ended on');
});

test("with nothing logged after the last notify, the hook's message is the tail unless logged before it", () => {
  const { log, turn, check } = setup();
  turn('fm', ['wake'], [reply('Ship it?'), notify('info', report('none'))]);
  // The pre-notify text is the hook's last message: nothing came after the notify.
  expect(check({ session: 'fm', tail: 'Ship it?' })).toBe('pass');
  // The closing text reached the hook before the daemon logged it.
  expect(check({ session: 'fm', tail: 'Done. Merge now?' })).toBe(
    'You ended on a question. Put it in needs',
  );
  log.append('fm', reply('Done. Merge now?'));
  expect(check({ session: 'fm', tail: 'Done. Merge now?' })).toBe(
    'You ended on a question. Put it in needs',
  );
});

test('a subagent notify does not pass the turn', () => {
  const { log, turn, check } = setup();
  turn('cap', ['manager:fm'], []);
  log.append('cap', { ...notify('done', report('none')), parent: 'tool1' });
  expect(check({ session: 'cap' })).toBe('Before you stop');
});

test("the hook's newer message joins text only partly logged, with or without a notify", () => {
  const { turn, check, told } = setup();
  turn('fm', ['wake'], [notify('info', report('none')), reply('Checking CI.')]);
  expect(check({ session: 'fm', tail: 'Checking CI.' })).toBe('pass');
  expect(check({ session: 'fm', tail: 'Merge now?' })).toBe(
    'You ended on a question. Put it in needs',
  );
  turn('cap', ['manager:fm'], [notify('done', report('none')), reply('All set.')]);
  expect(check({ session: 'cap', tail: '  All set.\n' })).toBe('pass');
  turn('cap', ['manager:fm'], [reply('Looking.')]);
  expect(told({ session: 'cap', tail: 'Which branch?' })).toContain(
    'Put any question you ended on',
  );
});

test('a captain spawned without flux_ask is told to report blocked, not to ask', () => {
  const { turn, told } = setup(['cap']);
  turn('cap', ['manager:fm'], [reply('hm')]);
  expect(told({ session: 'cap' })).toMatch(
    /^Before you stop: end with flux_notify done, or blocked/u,
  );
  expect(told({ session: 'cap' })).not.toContain('flux_ask');
});

// ADR 0063 § 3: flux_choices and flux_push are optional. A top-level turn never needs either to
// end, and one that called them is judged on its report as if it had not.
test('a turn ends without flux_choices or flux_push, and neither stands in for its report', () => {
  const { turn, check } = setup();
  const extras: EventInput[] = [
    { type: 'choices', payload: { options: ['Yes', 'No'] } },
    { type: 'push', payload: { text: 'help' } },
  ];
  turn('fm', ['wake'], [notify('info', report('none'))]);
  expect(check({ session: 'fm' })).toBe('pass');
  turn('solo', ['wake'], [reply('Which one?')]);
  expect(check({ session: 'solo' })).toBe('pass');
  turn('fm', ['wake'], [...extras, reply('done')]);
  expect(check({ session: 'fm' })).toBe('Before you stop');
  turn('fm', ['wake'], [...extras, notify('info', report('none'))]);
  expect(check({ session: 'fm' })).toBe('pass');
});
