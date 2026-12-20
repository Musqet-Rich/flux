import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { sessionActivity } from './session-activity.ts';
import { updateTexts } from './update-texts.ts';

// ADR 0048: what a graceful update reads of each session, from its logged events and agent exits.

const minute = 60_000;

const event = (session: string, type: string, payload: object, parent?: string): FluxEvent =>
  ({
    session,
    seq: 1,
    at: '',
    type,
    payload,
    ...(parent === undefined ? {} : { parent }),
  }) as unknown as FluxEvent;

const state = (session: string, s: string) => event(session, 'session.state', { state: s });
const started = (session: string, taskId: string, background: boolean, agentType?: string) =>
  event(session, 'task.started', {
    taskId,
    toolUseId: 'u',
    description: `task ${taskId}`,
    background,
    ...(agentType === undefined ? {} : { agentType }),
  });
const ended = (session: string, taskId: string) =>
  event(session, 'task.ended', { taskId, status: 'completed', summary: '' });
const warning = (session: string) =>
  event(session, 'msg.user', { text: updateTexts.warning('1.5.0', '1.6.0', minute) });

test('a session is busy while a turn runs, or while a background task of its counts', () => {
  let now = 0;
  const a = sessionActivity(() => now);
  a.observe(state('run', 'running'));
  a.observe(state('bg', 'running'));
  a.observe(started('bg', 't1', true));
  a.observe(state('bg', 'idle'));
  a.observe(state('fg', 'running'));
  a.observe(started('fg', 't2', false));
  a.observe(state('fg', 'idle'));
  expect(a.busy().toSorted()).toEqual(['bg', 'run']);
  expect(a.state('run')).toBe('running');
  expect(a.state('unknown')).toBe('idle');
  // Idle for 30 minutes, a background task (a dev server) stops holding the update back.
  now = 30 * minute;
  expect(a.busy()).toEqual(['run']);
});

test('a held lapse is not moved by the turn a warning starts', () => {
  let now = 0;
  const a = sessionActivity(() => now);
  a.observe(state('bg', 'running'));
  a.observe(started('bg', 't1', true));
  a.observe(state('bg', 'idle'));
  now = 20 * minute;
  a.hold('bg');
  a.observe(warning('bg'));
  // The warning's turn runs and ends: without the hold its lapse would run from here.
  a.observe(state('bg', 'running'));
  a.observe(state('bg', 'idle'));
  now = 29 * minute;
  expect(a.busy()).toEqual(['bg']);
  now = 30 * minute;
  expect(a.busy()).toEqual([]);
  a.release();
  expect(a.busy()).toEqual(['bg']);
});

test('holding a running session holds nothing: its lapse starts when its turn ends', () => {
  let now = 0;
  const a = sessionActivity(() => now);
  a.observe(state('bg', 'running'));
  a.observe(started('bg', 't1', true));
  a.hold('bg');
  a.observe(warning('bg'));
  now = 10 * minute;
  a.observe(state('bg', 'idle'));
  now = 39 * minute;
  expect(a.busy()).toEqual(['bg']);
  now = 40 * minute;
  expect(a.busy()).toEqual([]);
});

// The warning may reach the agent after the turn it was sent into has ended: the update waits for
// the turn that takes it.
test('a warned session is busy until its warning is logged and no turn has it still to take', () => {
  const waiting = new Set(['w']);
  const a = sessionActivity(
    () => 0,
    (session) => waiting.has(session),
  );
  a.observe(state('w', 'running'));
  a.observe(state('w', 'idle'));
  expect(a.busy()).toEqual([]);
  a.hold('w');
  expect(a.busy()).toEqual(['w']);
  // Another row is not the warning.
  a.observe(event('w', 'msg.user', { text: 'hi' }));
  a.observe(warning('w'));
  expect(a.busy()).toEqual(['w']);
  waiting.delete('w');
  expect(a.busy()).toEqual([]);
  a.observe(warning('unwarned'));
  expect(a.busy()).toEqual([]);
  a.hold('w');
  a.release();
  expect(a.busy()).toEqual([]);
});

test('what the restart stops is every session whose process is alive, with every open task', () => {
  const a = sessionActivity(() => 0);
  a.observe(state('c', 'running'));
  a.observe(started('c', 't1', false, 'Explore'));
  a.observe(started('c', 't2', true));
  a.observe(ended('c', 't2'));
  a.observe(state('q', 'waiting_user'));
  a.observe(state('i', 'running'));
  a.observe(state('i', 'idle'));
  // Never spawned in this daemon's life: no process to stop.
  a.observe(state('never', 'idle'));
  const sub = { taskId: 's', toolUseId: 'u', description: 'x', background: true };
  a.observe(event('c', 'task.started', sub, 'p'));
  expect(a.stopping()).toEqual([
    {
      session: 'c',
      tasks: [{ description: 'task t1', agentType: 'Explore' }],
      asking: false,
      idle: false,
      running: true,
    },
    { session: 'q', tasks: [], asking: true, idle: false, running: false },
    { session: 'i', tasks: [], asking: false, idle: true, running: false },
  ]);
});

test('an agent exit or an ended session takes its process and its tasks', () => {
  const a = sessionActivity(() => 0);
  a.observe(state('x', 'running'));
  a.observe(started('x', 't1', true));
  a.observe(state('y', 'running'));
  a.observe(started('y', 't2', true));
  let changes = 0;
  const off = a.onChange(() => {
    changes += 1;
  });
  a.exited('x', true);
  a.exited('unknown', true);
  a.observe(state('y', 'ended'));
  expect(a.busy()).toEqual([]);
  expect(a.stopping()).toEqual([]);
  off();
  a.observe(state('y', 'running'));
  expect(changes).toBe(3);
});

// The field case: a session inside a long tool call (a `flux_pr` waiting for a first read) has a
// running turn, so it is busy, and the marker records that its turn was running.
test('a session inside a long tool call is busy, and stopped mid-turn', () => {
  const a = sessionActivity(() => 0);
  a.observe(state('w', 'running'));
  a.observe(event('w', 'tool.start', { toolUseId: 'u', name: 'mcp__flux__flux_pr' }));
  expect(a.busy()).toEqual(['w']);
  expect(a.stopping()).toEqual([
    { session: 'w', tasks: [], asking: false, idle: false, running: true },
  ]);
});

// ADR 0042 § 20: a nudge sequence may carry on past a crash nobody caused, the session kept
// running and its next step spawning a new process with no state logged.
test('a crash a sequence carries past leaves the session running and alive, its tasks gone', () => {
  const a = sessionActivity(() => 0);
  a.observe(state('s', 'running'));
  a.observe(started('s', 't1', true));
  a.exited('s', false);
  expect(a.busy()).toEqual(['s']);
  expect(a.stopping()).toEqual([
    { session: 's', tasks: [], asking: false, idle: false, running: true },
  ]);
  // Not carried past: the supervisor logs it ended.
  a.observe(state('s', 'ended'));
  expect(a.busy()).toEqual([]);
  expect(a.stopping()).toEqual([]);
});

test('events that are not state or task events change nothing', () => {
  const a = sessionActivity();
  let changes = 0;
  a.onChange(() => {
    changes += 1;
  });
  a.observe(event('x', 'msg.user', { text: 'hi' }));
  a.observe(event('x', 'nonsense', {}));
  a.observe(ended('x', 'never-started'));
  expect(changes).toBe(0);
});
