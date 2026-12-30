import { expect, test } from 'vitest';

import { APP, BOX } from '../../test/box-log.ts';
import { runningBox } from '../../test/running-box.ts';
import type { BoxOptions, RunningBox } from '../../test/start-box.ts';
import { teamIn } from '../../test/team-world.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

interface World extends ReturnType<typeof teamIn> {
  readonly box: RunningBox;
  // Asks for one under this manager, and gives the code of its refusal, or `done`.
  readonly open: (reportsTo?: string, more?: { by?: string; agent?: string }) => string;
}

const agent = scriptedAgent(() => []);
const two = (box?: RunningBox): BoxOptions & { in?: string } => ({
  agents: new Map(
    ['claude', 'pi'].map((name) => [name, { agent: { ...agent, name }, ownModel: 'large' }]),
  ),
  ...(box && { in: box.folder }),
});

const worldIn = (box: RunningBox): World => ({
  box,
  ...teamIn(box.store),
  open: (reportsTo, { by, agent: kind = 'claude' } = {}) => {
    const args = { agent: kind, title: 'x', message: { text: 'x' } };
    const id = box.command(
      'session.open',
      { ...args, ...(reportsTo !== undefined && { reportsTo }) },
      by === undefined ? {} : { by: `session:${by}`, term: 1 },
    );
    const { state, code } = box.result(id) ?? {};
    return code ?? state ?? 'nothing';
  },
});
const world = async (): Promise<World> => worldIn(await runningBox(agent, two()));

// Who sent the first message of the first one that was opened.
const firstFrom = (box: RunningBox): string | undefined => box.bodies('queue')[0]?.from;

test('one that the operator opens under a Lead reports to it', async () => {
  const { box, add, open } = await world();
  const lead = add('lead', 'director');
  expect(open(lead)).toBe('done');
  expect(box.bodies('session.created').at(-1)).toMatchObject({ reportsTo: lead });
  expect(firstFrom(box)).toBe('operator');
});

test('a Lead needs a Director, and a Builder a Lead that is there and open', async () => {
  const { add, direct, settle, erase, open } = await world();
  expect(open('director')).toBe('no_manager');
  const boss = add('boss');
  direct(boss);
  expect(open('director')).toBe('done');
  const [settled, deleted] = [add('settled', 'director'), add('deleted', 'director')];
  settle(settled);
  erase(deleted);
  expect([settled, deleted, `${BOX}-nobody`].map((lead) => open(lead))).toEqual([
    'no_manager',
    'no_manager',
    'no_manager',
  ]);
  // That it is gone says more than what it was.
  const free = add('free');
  erase(free);
  expect(open(free)).toBe('no_manager');
  erase(boss);
  expect(open('director')).toBe('no_manager');
});

test('there is no fourth tier, and nothing under one that leads nobody', async () => {
  const { add, direct, open } = await world();
  const boss = add('boss');
  direct(boss);
  const builder = add('builder', add('lead', 'director'));
  expect([builder, add('free'), boss].map((one) => open(one))).toEqual([
    'not_a_lead',
    'not_a_lead',
    'not_a_lead',
  ]);
});

test('a manager opens under itself only, and the rest open nothing', async () => {
  const { box, add, direct, open } = await world();
  const [boss, free] = [add('boss'), add('free')];
  direct(boss);
  const [lead, other] = [add('lead', 'director'), add('other', 'director')];
  const builder = add('builder', lead);
  const targets = ['director', lead, other, undefined];
  const table = [boss, lead, builder, free].map((by) => targets.map((to) => open(to, { by })));
  const no = 'not_allowed';
  expect(table).toEqual([
    ['done', no, no, no],
    [no, 'done', no, no],
    [no, no, no, no],
    [no, no, no, no],
  ]);
  expect(firstFrom(box)).toBe(`session:${boss}`);
});

test('Pi may be a Builder or on its own, and leads nobody', async () => {
  const { add, direct, open } = await world();
  direct(add('boss'));
  const pi = { agent: 'pi' };
  expect(open('director', pi)).toBe('wrong_agent');
  expect(open(add('lead', 'director'), pi)).toBe('done');
  expect(open(undefined, pi)).toBe('done');
});

test.each([
  // The one that is there counts.
  ['Leads', 'director', 7],
  ['Builders', `${BOX}-lead`, 8],
])(
  'at most 8 %s are open, also after a restart, and settled ones do not count',
  async (_, to, free) => {
    const first = await world();
    first.direct(first.add('boss'));
    first.add('lead', 'director');
    expect(Array.from({ length: free }, () => first.open(to))).toEqual(
      Array.from({ length: free }, () => 'done'),
    );
    expect(first.open(to)).toBe('team_full');
    await first.box.sessions.close();
    const { box, open, settle } = worldIn(await runningBox(agent, two(first.box)));
    expect(open(to)).toBe('team_full');
    const one = box.store.values('session.created').find(({ body }) => body.reportsTo === to);
    settle(String(one?.session));
    expect([open(to), open(to)]).toEqual(['done', 'team_full']);
  },
);

test('of two that come together for the last place, one gets it', async () => {
  const { box, add } = await world();
  const lead = add('lead', 'director');
  box.store.append([{ kind: 'setting', body: { name: 'team-limit', value: 1 } }]);
  const args = { agent: 'claude', title: 'x', message: { text: 'x' }, reportsTo: lead };
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  box.store.append(
    ids.map((id) => ({
      kind: 'command' as const,
      body: { id, to: BOX, name: 'session.open', args, by: `app:${APP}`, until: 60_000 },
    })),
  );
  box.sessions.look();
  expect(ids.map((id) => box.result(id)?.code)).toEqual([null, 'team_full']);
});
