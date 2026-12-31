import { expect, test } from 'vitest';

import { openedBy } from '../../test/opened-by.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { teamIn } from '../../test/team-world.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { openLimit } from './open-limit.ts';

const { most, day } = openLimit;
const start = Date.UTC(2026, 0, 15, 12);

interface World {
  readonly folder: string;
  readonly clock: { now: number };
  readonly lead: string;
  readonly box: RunningBox;
  readonly restart: () => Promise<void>;
  // Has the Lead ask for a Builder, or an app. Gives the code of its refusal, or `done`.
  readonly open: (by?: 'app') => string;
}

const world = async (): Promise<World> => {
  const folder = await tempFolder();
  const clock = { now: start };
  const now = (): number => clock.now;
  const begin = (): Promise<RunningBox> =>
    runningBox(
      scriptedAgent(() => []),
      { in: folder, now },
    );
  let box = await begin();
  const team = teamIn(box.store);
  team.direct(team.add('boss'));
  const lead = team.add('lead', 'director');
  box.store.append([{ kind: 'setting', body: { name: 'team-limit', value: 1000 } }]);
  return {
    folder,
    clock,
    lead,
    get box() {
      return box;
    },
    restart: async () => {
      await box.sessions.close();
      box = await begin();
    },
    open: (by) => {
      const args = { agent: 'claude', title: 'x', message: { text: 'x' }, reportsTo: lead };
      const more = by === 'app' ? {} : { by: `session:${lead}`, term: 1 };
      const { state, code } = box.result(box.command('session.open', args, more)) ?? {};
      return code ?? state ?? 'nothing';
    },
  };
};

test('the 200th that a session opens within 24 hours is opened, and the next one is not', async () => {
  const { box, lead, open } = await world();
  expect(most).toBe(200);
  openedBy(box.store, lead, 198);
  expect([open(), open(), open(), open()]).toEqual([
    'done',
    'done',
    'opened_enough',
    'opened_enough',
  ]);
  // All sessions of the box together.
  const count = box.store.openedBySessions(start - day).length;
  expect(count).toBe(200);
});

test('the operator is never refused, and what they open does not count', async () => {
  const { box, lead, open } = await world();
  openedBy(box.store, undefined, 300);
  expect(open()).toBe('done');
  openedBy(box.store, lead, 199);
  expect(open()).toBe('opened_enough');
  expect([open('app'), open('app')]).toEqual(['done', 'done']);
});

test('settled, archived and deleted ones count, also after a restart', async () => {
  const one = await world();
  const ids = openedBy(one.box.store, one.lead, 200);
  const team = teamIn(one.box.store);
  for (const id of ids.slice(0, 100)) team.settle(id);
  for (const id of ids.slice(100)) team.erase(id);
  expect(one.open()).toBe('opened_enough');
  await one.restart();
  expect(one.open()).toBe('opened_enough');
});

test('one more can be opened a day after the first of the last 200, and no sooner', async () => {
  const { box, clock, lead, open } = await world();
  openedBy(box.store, lead, 1);
  clock.now += 60_000;
  openedBy(box.store, lead, 199);
  expect(openLimit.until(box.store, clock.now)).toBe(start + day);
  clock.now = start + day - 1;
  expect(open()).toBe('opened_enough');
  clock.now = start + day;
  expect([open(), open()]).toEqual(['done', 'opened_enough']);
  expect(openLimit.until(box.store, clock.now)).toBe(start + day + 60_000);
});

test('ones that the clock says are yet to come hold nobody back', async () => {
  const { box, clock, lead, open } = await world();
  openedBy(box.store, lead, 200);
  clock.now -= 30 * day;
  expect(open()).toBe('done');
});
