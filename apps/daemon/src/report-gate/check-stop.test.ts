import { expect, test } from 'vitest';

import type { EventInput } from '../create-event-log.ts';
import { createEventLog } from '../create-event-log.ts';
import { createSessionStore } from '../create-session-store.ts';
import { openDatabase } from '../open-database.ts';
import type { StopCheck } from './check-stop.ts';
import { checkStop } from './check-stop.ts';

// The daemon's half of the report gate (ADR 0042 § 19) over a real log and store: `fm` is a
// `chain` manager, `cap` a captain under it, `solo` outside the tree and `pi` a pi captain.

const report = (needs: string): string => `status: s / needs: ${needs} / next: n`;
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
  sessions.create({ ...row, session: 'fm', harness: 'claude', manager: true, chain: true });
  sessions.create({ ...row, session: 'cap', harness: 'claude', parent: 'fm' });
  sessions.create({ ...row, session: 'solo', harness: 'claude' });
  sessions.create({ ...row, session: 'pi', harness: 'pi', parent: 'fm' });
  // One turn of `session`, started by `provenance`, then `events`.
  const turn = (session: string, provenance: string[], events: EventInput[]): void => {
    log.append(session, { type: 'turn.started', payload: { provenance } });
    for (const event of events) log.append(session, event);
  };
  // What the agent is told, or `pass`.
  // `null` leaves the gate to its constant, which is off.
  const told = (request: StopCheck, gate: boolean | null = true): string =>
    checkStop({ log, sessions, ...(gate === null ? {} : { gate }) }, request).block ?? 'pass';
  // Its first words.
  const check = (request: StopCheck, gate?: boolean | null): string =>
    told(request, gate).split(':')[0] ?? '';
  return { turn, check, told };
};

test('with the chain gate off, nothing is gated', () => {
  const { turn, check } = setup();
  turn('cap', ['manager:fm'], [reply('working')]);
  expect(check({ session: 'cap' }, null)).toBe('pass');
  expect(check({ session: 'cap' }, false)).toBe('pass');
});

test('a captain or manager with no report is blocked; a flat or pi session is not', () => {
  const { turn, check } = setup();
  for (const session of ['cap', 'fm', 'solo', 'pi']) turn(session, ['wake'], [reply('hm')]);
  expect(check({ session: 'cap' })).toBe('Before you stop');
  expect(check({ session: 'fm' })).toBe('Before you stop');
  expect(check({ session: 'solo' })).toBe('pass');
  expect(check({ session: 'pi' })).toBe('pass');
});

test('a turn with operator or self provenance is exempt; one the agent started is not', () => {
  const { turn, check } = setup();
  turn('cap', ['manager:fm', 'operator'], []);
  expect(check({ session: 'cap' })).toBe('pass');
  turn('cap', ['self'], []);
  expect(check({ session: 'cap' })).toBe('pass');
  turn('cap', [], []);
  expect(check({ session: 'cap' })).toBe('Before you stop');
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

test('a quiet info passes a captain only while it has a background task open', () => {
  const { turn, check } = setup();
  turn('cap', ['manager:fm'], [notify('info', report('none'))]);
  expect(check({ session: 'cap' })).toBe('Before you stop');
  expect(check({ session: 'cap', background: true })).toBe('pass');
});

test('the text after the last notify decides a trailing question', () => {
  const { turn, check } = setup();
  turn('fm', ['wake'], [reply('Ship it?'), notify('info', report('none')), reply('Waiting.')]);
  expect(check({ session: 'fm' })).toBe('pass');
  turn('fm', ['wake'], [notify('info', report('none')), reply('All green.\nShip it?')]);
  expect(check({ session: 'fm' })).toBe('You ended on a question. Put it in needs');
});

test("the hook's last message stands in only when the turn has no notify and no text logged", () => {
  const { turn, check, told } = setup();
  turn('fm', ['wake'], []);
  expect(told({ session: 'fm', tail: 'Which one?' })).toContain('Put any question you ended on');
  turn('fm', ['wake'], [notify('info', report('none'))]);
  expect(check({ session: 'fm', tail: 'Which one?' })).toBe('pass');
});
