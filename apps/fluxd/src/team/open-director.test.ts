import { expect, test } from 'vitest';

import { APP, BOX } from '../../test/box-log.ts';
import { lookAlways } from '../../test/look-always.ts';
import { named } from '../../test/named.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { teamIn, type TeamWorld } from '../../test/team-world.ts';
import type { Agent } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const needs = ['open-director'];
const args = { agent: 'claude', title: 'Lead them', message: { text: 'Hello' } };

const inForce = ({ store }: RunningBox): { value: unknown; stamp: number | null } => {
  const found = store.values('setting').find(({ body }) => body.name === 'director');
  return { value: found?.body.value, stamp: found?.stamp ?? null };
};

interface World {
  readonly box: RunningBox;
  readonly team: Omit<TeamWorld, 'log'>;
  // Opens one in place of what was in force with this stamp. Gives back its id, or why there is none.
  readonly open: (
    stamp: number | null,
    more?: { id?: string; agent?: string; by?: string },
  ) => string;
}

const worldIn = (box: RunningBox): World => ({
  box,
  team: teamIn(box.store),
  open: (stamp, { agent = 'claude', id = crypto.randomUUID(), by } = {}) => {
    const sender = by === undefined ? {} : { by: `session:${by}`, term: 1 };
    const more = { id, needs, ...sender };
    box.command('session.open', { ...args, agent, asDirector: { stamp } }, more);
    const { code, answer } = box.result(id) ?? {};
    return code ?? (answer as { session: string }).session;
  },
});

const plain = scriptedAgent(() => []);
const here = (agent: Agent) => ({
  features: needs,
  agents: new Map(
    ['claude', 'pi'].map((name) => [name, { agent: named(agent), ownModel: 'large' }]),
  ),
});
const world = async (agent = plain): Promise<World> =>
  worldIn(await runningBox(agent, here(agent)));

// What the agent is given, and which tools it has then.
const told = (): { agent: Agent; seen: { tools: string[]; text: string }[] } => {
  const seen: { tools: string[]; text: string }[] = [];
  const agent: Agent = {
    ...plain,
    start: async (options) => {
      const session = await plain.start(options);
      const send = session.send.bind(session);
      const tools = options.tools?.list.map(({ name }) => name) ?? [];
      return Object.assign(session, {
        send: (message: Parameters<typeof send>[0]) => {
          seen.push({ tools, text: message.text });
          return send(message);
        },
      });
    },
  };
  return { agent, seen };
};

test('it has the card and the tools of the Director in its first turn', async () => {
  const { agent, seen } = told();
  const { box, open } = await world(agent);
  lookAlways(box);
  const session = open(null);
  await box.turns(session, 1);
  expect(seen).toEqual([
    {
      tools: expect.arrayContaining(['flux_open']) as string[],
      text: expect.stringMatching(/You are the Director\.[^]*\n\nHello$/u) as string,
    },
  ]);
  // It never was anything else, so the chat has no word of it.
  expect(box.bodies('note', session)).toEqual([]);
});

test('the one before it is an ordinary session at once, and its Leads follow the new one', async () => {
  const { box, team, open } = await world();
  const boss = team.add('boss');
  team.direct(boss);
  const lead = team.add('lead', 'director');
  const session = open(inForce(box).stamp);
  expect(inForce(box).value).toBe(session);
  expect(team.row(session).reportsTo).toBeNull();
  const asked = box.command(
    'session.open',
    { ...args, reportsTo: 'director' },
    { by: `session:${boss}`, term: 1 },
  );
  expect(box.result(asked)?.code).toBe('not_allowed');
  expect(team.row(lead).reportsTo).toBe('director');
});

test('a choice that was made since stands, and nothing is opened', async () => {
  const { box, team, open } = await world();
  // None was seen, and there is one now.
  team.direct(team.add('boss'));
  expect(open(null)).toBe('newer');
  const seen = inForce(box).stamp;
  const other = team.add('other');
  team.direct(other);
  expect(open(seen)).toBe('newer');
  // Nor that there is to be none.
  team.direct(null);
  expect(open(seen)).toBe('newer');
  expect(inForce(box).value).toBeNull();
  expect(box.bodies('session.created')).toHaveLength(2);
  expect(open(inForce(box).stamp)).toBe(inForce(box).value);
});

test('a box that has not heard yet of the one that was seen opens it all the same', async () => {
  const { box, team, open } = await world();
  team.direct(team.add('boss'));
  const session = open(Number(inForce(box).stamp) + 5);
  expect(inForce(box).value).toBe(session);
});

test('a Director that was chosen while its box slept stands when it wakes', async () => {
  const { box, team } = await world();
  const seen = { stamp: null };
  await box.sessions.close();
  const id = crypto.randomUUID();
  const order = { id, to: BOX, name: 'session.open', args: { ...args, asDirector: seen }, needs };
  box.store.append([{ kind: 'command', body: { ...order, by: `app:${APP}`, until: 60_000 } }]);
  const boss = team.add('boss');
  team.direct(boss);
  const next = await runningBox(plain, { ...here(plain), in: box.folder });
  next.sessions.look();
  expect(next.result(id)?.code).toBe('newer');
  expect(inForce(next).value).toBe(boss);
});

test('the same one twice opens one session, and chooses it once', async () => {
  const { box, team, open } = await world();
  const id = crypto.randomUUID();
  const session = open(null, { id });
  const other = team.add('other');
  team.direct(other);
  expect(open(null, { id })).toBe(session);
  expect(box.bodies('session.created')).toHaveLength(2);
  expect(inForce(box).value).toBe(other);
});

test('one that reports to somebody cannot be opened as the Director', async () => {
  const { box, team } = await world();
  team.direct(team.add('boss'));
  const both = { ...args, reportsTo: 'director', asDirector: { stamp: null } };
  expect(box.result(box.command('session.open', both, { needs }))?.code).toBe('unsupported');
  expect(box.bodies('session.created')).toHaveLength(1);
});

test('Pi cannot be opened as the Director, and no session can open one', async () => {
  const { box, team, open } = await world();
  expect(open(null, { agent: 'pi' })).toBe('wrong_agent');
  const boss = team.add('boss');
  team.direct(boss);
  const { stamp } = inForce(box);
  expect(open(stamp, { by: boss })).toBe('not_allowed');
  expect(open(stamp, { by: team.add('free') })).toBe('not_allowed');
  expect(inForce(box)).toEqual({ value: boss, stamp });
  expect(box.bodies('session.created')).toHaveLength(2);
});
