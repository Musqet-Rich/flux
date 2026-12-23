import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';
import { restartRig } from '../../test/restart-rig.ts';
import type { StoppedSession } from '../self-update-marker.ts';

// A start after a clean stop (ADR 0042 § 12): every session is stored idle, and the stop's record
// says what each was doing. Tree: `m` > `turn`, `task`, `both`, `op`, `done`, `quiet`, `lead`.

const { settle, paused } = restartRig;

const stop = (session: string, running: boolean, tasks: string[] = []): StoppedSession => ({
  session,
  running,
  idle: !running && tasks.length === 0,
  tasks: tasks.map((description) => ({ description })),
});

const stopped = [
  stop('turn', true),
  stop('task', false, ['npm test', 'watch CI [flux wake]']),
  stop('both', true, ['explore the repo']),
  stop('op', true),
  stop('done', true),
  stop('quiet', false),
  stop('lead', true, ['a build']),
  stop('gone', true),
];

const fleet = (): DeliveryHarness => {
  const h = deliveryHarness();
  for (const session of ['turn', 'task', 'both', 'op', 'done', 'quiet', 'lead']) {
    const lead = session === 'lead' ? { manager: true, chain: true } : {};
    h.sessions.create({ ...h.sessions.get('c'), session, title: session, parent: 'm', ...lead });
    const provenance = session === 'op' ? ['operator'] : ['manager:m'];
    h.append(session, 'turn.started', { provenance });
  }
  // `done` ended its turn while the agents were closed: nothing of it was lost. `both`'s ended on
  // the error the close gave it.
  h.append('done', 'turn.ended', {});
  h.append('both', 'turn.ended', { error: true });
  return h;
};

const told = (h: DeliveryHarness) => h.entries().map((e) => [e.child, e.kind, e.waking, e.text]);

const resuming =
  'it was told and is resuming by itself, so send nothing; that turn reports to you when it ends';
const operators =
  'it was told and is resuming by itself, so send nothing; that turn does not report to you, so read it for the outcome';

test('after a self-update one wake tells the manager of every child it stopped', () => {
  const h = fleet();
  const run = settle(h, { selfUpdate: true, stopped });
  expect(told(h)).toEqual([
    ['turn', 'restarted', true, ''],
    [
      'task',
      'note',
      true,
      `the daemon restarted; ${resuming}. Stopped with it: npm test; watch CI \\[flux wake]`,
    ],
    [
      'both',
      'restarted',
      true,
      'the daemon restarted during its turn. Stopped with it: explore the repo',
    ],
    ['op', 'note', false, `the daemon restarted during its turn; ${operators}.`],
    [
      'lead',
      'note',
      false,
      'restarted; resuming its own Builders; the daemon restarted during its turn. Stopped with it: a build',
    ],
  ]);
  // Only a child whose manager drives it is told to stand down; the rest resume themselves.
  expect(run.restarted).toEqual(['turn', 'both']);
  // Of those, the operator's own turn is the one whose end stays the operator's.
  expect(run.resuming).toEqual(['task', 'lead']);
  h.advance(5000);
  expect(h.sent).toHaveLength(1);
  expect(h.sent[0]).toContain('[flux wake] 5 entries');
});

test('after an ordinary restart they wait under the pause, saying nobody told the child', () => {
  const h = fleet();
  const run = settle(h, { stopped });
  expect(h.entries().map((e) => [e.child, e.waking])).toEqual([
    ['turn', false],
    ['task', false],
    ['both', false],
    ['op', false],
    ['lead', false],
  ]);
  expect(h.entries()[1]?.text).toContain('it has not been told, so send to it if it should');
  expect(paused(h)).toBe(true);
  expect(run.pushes.map((p) => p.summary)).toEqual(['Flux restarted. Interrupted: m, lead.']);
});

test('an archived child, one with no manager and routing off leave no entry', () => {
  const h = fleet();
  h.sessions.setArchived('turn', true);
  settle(h, { selfUpdate: true, stopped: [stop('turn', true), stop('m', true, ['x'])] });
  h.routing.on = false;
  settle(h, { selfUpdate: true, stopped: [stop('task', false, ['x'])] });
  expect(told(h)).toEqual([]);
});

test('a child resuming itself never hides that an earlier restart cut its manager’s turn off', () => {
  const h = fleet();
  settle(h, { stopped: [stop('turn', true)] });
  settle(h, { selfUpdate: true, stopped: [stop('turn', false, ['npm test'])] });
  expect(h.entries().map((e) => [e.kind, e.waking, e.state])).toEqual([
    ['restarted', false, 'queued'],
    ['note', true, 'queued'],
  ]);
});

test('an operator’s follow-up, or the box’s own row, folded into their turn leaves it theirs', () => {
  const h = fleet();
  h.append('op', 'msg.user', { text: 'also the docs', from: 'operator' });
  h.append('op', 'msg.user', { text: 'save your notes', from: 'self' });
  expect(settle(h, { selfUpdate: true, stopped: [stop('op', true)] }).restarted).toEqual([]);
  expect(h.entries().map((e) => [e.kind, e.waking])).toEqual([['note', false]]);
  h.append('op', 'msg.user', { text: 'and this', from: 'manager:m' });
  expect(settle(h, { selfUpdate: true, stopped: [stop('op', true)] }).restarted).toEqual(['op']);
});

test('a child stopped again while it was resuming resumes again, and still reports', () => {
  const h = fleet();
  h.append('turn', 'turn.started', { provenance: ['update'] });
  h.append('turn', 'msg.user', { text: 'Flux: …', from: 'update' });
  // The operator joined in: what it resumes is still reported.
  h.append('task', 'turn.started', { provenance: ['update'] });
  h.append('task', 'msg.user', { text: 'and the docs', from: 'operator' });
  const run = settle(h, { selfUpdate: true, stopped: [stop('turn', true), stop('task', true)] });
  expect([run.restarted, run.resuming]).toEqual([[], ['turn', 'task']]);
  h.routing.on = false;
  expect(settle(h, { selfUpdate: true, stopped: [stop('turn', true)] }).resuming).toEqual([]);
});

test('the box’s own turn after the operator’s, cut off, still carries on the operator’s work', () => {
  const h = fleet();
  for (const session of ['op', 'turn']) h.append(session, 'turn.started', { provenance: ['self'] });
  const run = settle(h, { selfUpdate: true, stopped: [stop('op', true), stop('turn', true)] });
  expect([run.restarted, run.resuming]).toEqual([[], ['turn']]);
  expect(h.entries()[0]?.text).toContain('does not report to you');
});

test('a manager’s write still held behind the box’s turn does not make that turn the manager’s', () => {
  const h = fleet();
  h.append('turn', 'turn.started', { provenance: ['self'] });
  h.append('turn', 'msg.user', { text: 'next job', from: 'manager:m', deferred: true });
  expect(settle(h, { selfUpdate: true, stopped: [stop('turn', true)] }).restarted).toEqual([]);
});

test('on opencode a write queued behind a turn that ended is cut off', () => {
  const h = fleet();
  const base = { ...h.sessions.get('c'), parent: 'm' };
  for (const harness of ['opencode', 'claude'] as const) {
    h.sessions.create({ ...base, session: harness, harness });
    h.append(harness, 'turn.started', { provenance: ['manager:m'] });
    h.append(harness, 'msg.user', { text: 'and B', from: 'manager:m' });
    h.append(harness, 'turn.ended', {});
  }
  const both = [stop('opencode', true), stop('claude', true)];
  expect(settle(h, { selfUpdate: true, stopped: both }).restarted).toEqual(['opencode']);
});

test('a Lead cut off in the operator’s turn is not said to be resuming its own Builders', () => {
  const h = fleet();
  h.append('lead', 'turn.started', { provenance: ['operator'] });
  settle(h, { stopped: [stop('lead', true)] });
  expect(h.entries().map((e) => e.text)).toEqual([
    'the daemon restarted during its turn; it has not been told, so send to it if it should carry on.',
  ]);
});

test('a task that completed while the agents were closing was not stopped', () => {
  const h = fleet();
  const ended = (taskId: string) =>
    h.append('task', 'task.ended', { taskId, status: 'completed', summary: '' });
  ended('t1');
  // An id used again: the later run was open at the stop.
  ended('t3');
  const again = { taskId: 't3', toolUseId: 'u', description: 'three', background: true };
  h.append('task', 'task.started', again);
  h.append('task', 'task.ended', { taskId: 't2', status: 'stopped', summary: '' });
  const tasks = ['one', 'two', 'three'].map((description, i) => ({
    id: `t${String(i + 1)}`,
    description,
  }));
  settle(h, { selfUpdate: true, stopped: [{ ...stop('task', false), idle: false, tasks }] });
  expect(h.entries().map((e) => e.text)).toEqual([
    `the daemon restarted; ${resuming}. Stopped with it: two; three`,
  ]);
});
