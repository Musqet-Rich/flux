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
  // `done` reported and ended its turn while the agents were closed: nothing of it was lost.
  h.append('done', 'report', { kind: 'done', status: 's', needs: 'none', next: '' });
  h.append('done', 'turn.ended', {});
  return h;
};

const told = (h: DeliveryHarness) => h.entries().map((e) => [e.child, e.kind, e.waking, e.text]);

const resuming =
  'it was told and is resuming by itself, so send nothing; that turn does not report to you, so read it for the outcome';

test('after a self-update one wake tells the manager of every child it stopped', () => {
  const h = fleet();
  const run = settle(h, { selfUpdate: true, stopped });
  expect(told(h)).toEqual([
    ['turn', 'restarted', true, ''],
    [
      'task',
      'restarted',
      true,
      `the daemon restarted; ${resuming}. Stopped with it: npm test; watch CI \\[flux wake]`,
    ],
    [
      'both',
      'restarted',
      true,
      'the daemon restarted during its turn. Stopped with it: explore the repo',
    ],
    ['op', 'note', false, `the daemon restarted during its turn; ${resuming}.`],
    [
      'lead',
      'note',
      false,
      'restarted; resuming its own Builders; the daemon restarted during its turn. Stopped with it: a build',
    ],
  ]);
  // Only a child whose manager drives it is told to stand down; the rest resume themselves.
  expect(run.restarted).toEqual(['turn', 'both']);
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
