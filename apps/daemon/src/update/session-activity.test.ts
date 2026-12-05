import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { sessionActivity } from './session-activity.ts';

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

test('what the restart would stop lists every open task, and the sessions asking or warned', () => {
  const a = sessionActivity(() => 0);
  a.observe(state('c', 'running'));
  a.observe(started('c', 't1', false, 'Explore'));
  a.observe(started('c', 't2', true));
  a.observe(ended('c', 't2'));
  a.observe(state('q', 'waiting_user'));
  a.observe(state('i', 'idle'));
  const sub = { taskId: 's', toolUseId: 'u', description: 'x', background: true };
  a.observe(event('c', 'task.started', sub, 'p'));
  expect(a.stopping(['w', 'c'])).toEqual([
    { session: 'c', tasks: [{ description: 'task t1', agentType: 'Explore' }], asking: false },
    { session: 'q', tasks: [], asking: true },
    { session: 'w', tasks: [], asking: false },
  ]);
});

test('an agent exit or an ended session takes its tasks', () => {
  const a = sessionActivity(() => 0);
  a.observe(started('x', 't1', true));
  a.observe(started('y', 't2', true));
  let changes = 0;
  const off = a.onChange(() => {
    changes += 1;
  });
  a.exited('x');
  a.observe(state('y', 'ended'));
  expect(a.busy()).toEqual([]);
  expect(a.stopping()).toEqual([]);
  off();
  a.observe(state('y', 'running'));
  expect(changes).toBe(2);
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
