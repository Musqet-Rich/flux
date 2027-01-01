import type { OfferedAgent, TestedWith } from '@flux/protocol';
import { offeredAgent } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { offers } from '../test/choosy-agent.ts';
import { open } from '../test/running-agent.ts';
import type { Agent, AgentCheck, AgentOffers } from './agent/agent.ts';
import { AgentUnusableError } from './agent/agent-unusable-error.ts';
import { NoSignInAnswerError } from './agent/no-sign-in-answer-error.ts';
import { scriptedAgent } from './agent/scripted-agent.ts';
import { type OfferedAgents, offeredAgents } from './offered-agents.ts';

const only = (id: string, version = '1.0.0'): AgentOffers => ({
  version,
  models: [{ id, name: id, efforts: [] }],
});

interface World extends OfferedAgents {
  readonly changed: ReturnType<typeof vi.fn>;
  readonly check: () => Promise<AgentCheck | undefined>;
  readonly start: () => Promise<void>;
}

interface Says {
  // What its check lists.
  checked?: AgentOffers;
  // What a session lists.
  inSession?: AgentOffers;
  // All that its check says.
  check?: AgentCheck;
}

const goodWith = (checked?: AgentOffers): AgentCheck => ({
  usable: true,
  version: '1.0.0',
  tested: true,
  ...(checked && { offers: checked }),
});

const world = (
  { checked, inSession = offers, check = goodWith(checked) }: Says,
  known: readonly OfferedAgent[] = [],
): World => {
  const agent: Agent = scriptedAgent(() => [], { check, offers: inSession });
  const changed = vi.fn<() => void>();
  const agents = new Map([['claude', { agent, ownModel: 'large' }]]);
  const all = offeredAgents({ agents, known, changed });
  const heard = all.agents.get('claude')?.agent;
  return {
    ...all,
    changed,
    check: async () => heard?.check({}),
    start: async () => {
      if (heard) await open(heard);
    },
  };
};

const unchecked = { own: 'large', pictures: false, models: [] };

test('until an agent has said what it has, it is told of without models', async () => {
  const { list, check, changed } = world({ checked: offers });
  expect(list()).toEqual([{ id: 'claude', ...unchecked }]);
  expect(list().every((one) => offeredAgent(one))).toBe(true);
  await expect(check()).resolves.toMatchObject({ usable: true });
  expect(list()).toEqual([{ id: 'claude', own: 'large', pictures: false, ...offers }]);
  await check();
  expect(changed).toHaveBeenCalledTimes(1);
});

test('a session knows better than a check, until there is another version', async () => {
  const { list, check, start } = world({ checked: only('free'), inSession: only('paid') });
  await start();
  await check();
  expect(list()).toMatchObject([only('paid')]);
  const later = world({ checked: only('newer', '2.0.0') }, list());
  expect(later.list()).toMatchObject([only('paid')]);
  await later.check();
  expect(later.list()).toMatchObject([only('newer', '2.0.0')]);
});

test('one that has no models for nobody keeps those of its last session, with its new version', async () => {
  const none: AgentOffers = { version: '2.0.0', models: [] };
  const { list, check } = world({ checked: none });
  await check();
  expect(list()).toMatchObject([none]);
  const later = world({ checked: none }, [{ id: 'claude', own: 'large', ...offers }]);
  await later.check();
  expect(later.list()).toMatchObject([{ version: '2.0.0', models: offers.models }]);
});

test('it is told whether the agent is shown pictures', () => {
  const taken = { kinds: ['image/png'], bytes: 1, together: 1, side: 1 };
  const inner = scriptedAgent(() => []);
  const agent = { ...inner, features: { ...inner.features, pictures: taken } };
  const known = [{ id: 'claude', own: 'large', ...offers }];
  const agents = new Map([['claude', { agent, ownModel: 'large' }]]);
  const { list } = offeredAgents({ agents, known, changed: () => {} });
  expect(list()).toMatchObject([{ pictures: true }]);
});

test('one that is not installed any more is not told of', () => {
  const known = [{ id: 'claude', own: 'large', ...offers }];
  const all = offeredAgents({ agents: new Map([['claude', undefined]]), known, changed: () => {} });
  expect(all.list()).toEqual([]);
  expect(all.agents.get('claude')).toBeUndefined();
});

test('a check that lists nothing, or what the log would refuse, changes nothing', async () => {
  const none = world({});
  await none.check();
  expect(none.list()).toEqual([{ id: 'claude', ...unchecked }]);
  const odd = world({ checked: only('') });
  await odd.check();
  expect(odd.list()).toEqual([{ id: 'claude', ...unchecked }]);
  expect(odd.changed).not.toHaveBeenCalled();
});

const testedWith = (version: string): TestedWith => ({ oldest: '1', newest: '2', is: version });

test('it is told how the version there is stands to those that were tested', () => {
  const agents = new Map([
    ['claude', { agent: { ...scriptedAgent(() => []), testedWith }, ownModel: 'large' }],
  ]);
  const said = { oldest: '0', newest: '0', is: 'newer' };
  const known = [{ id: 'claude', own: 'large', version: '1.0.0', models: [], tested: said }];
  // By this release, and not by the one that wrote it down.
  expect(offeredAgents({ agents, known, changed: () => {} }).list()).toMatchObject([
    { version: '1.0.0', tested: { oldest: '1', newest: '2', is: '1.0.0' } },
  ]);
});

test('one that does not do what Flux needs is not said to be tested, until it does again', async () => {
  const inner = scriptedAgent(() => []);
  const good: AgentCheck = { usable: true, version: '1.0.0', tested: true, offers };
  const bad: AgentCheck = { usable: false, reason: 'made up' };
  const check = vi.fn<Agent['check']>().mockResolvedValue(good);
  const signIn = vi.fn<Agent['signIn']>(inner.signIn);
  const agent: Agent = { ...inner, testedWith, check, signIn };
  const changed = vi.fn<() => void>();
  const agents = new Map([['claude', { agent, ownModel: 'large' }]]);
  const { agents: heard, list } = offeredAgents({ agents, known: [], changed });
  const here = heard.get('claude')?.agent;
  const place = { env: {}, folder: '/', accountFolder: '/' };
  await here?.check({});
  const all = list();
  expect(all).toMatchObject([{ version: '1.0.0', tested: { is: '1.0.0' } }]);
  check.mockResolvedValue(bad);
  signIn.mockRejectedValueOnce(new AgentUnusableError('made up'));
  await expect(here?.signIn(place)).rejects.toThrow('made up');
  await here?.check({});
  expect(list()).toEqual([
    { id: 'claude', own: 'large', pictures: false, trouble: 'made up', models: offers.models },
  ]);
  // One that does not say who is signed in was looked at first, and is in order.
  signIn.mockRejectedValueOnce(new NoSignInAnswerError());
  await expect(here?.signIn(place)).rejects.toThrow('did not say');
  expect(list()).toEqual(all);
  await here?.signIn(place);
  expect(list()).toEqual(all);
  expect(changed).toHaveBeenCalledTimes(3);
  // At the end of fluxd a check is given up, which says nothing.
  here?.close();
  await here?.check({});
  expect(list()).toEqual(all);
});

const broken = (reason: string, known: readonly OfferedAgent[] = []): World =>
  world({ check: { usable: false, reason } }, known);

test('one that cannot be used is told of with the reason, also if it never said what it has', async () => {
  const { list, check, changed } = broken('It is too old.');
  await check();
  const said = { id: 'claude', own: 'large', pictures: false, models: [] };
  expect(list()).toEqual([{ ...said, trouble: 'It is too old.' }]);
  await check();
  expect(changed).toHaveBeenCalledTimes(1);
});

test('another reason is news, and one of any length fits the log', async () => {
  const { list, check, changed } = broken('x'.repeat(5000), [
    { id: 'claude', own: 'large', models: [], trouble: 'It is too old.' },
  ]);
  // As it was before a restart, until it is checked.
  expect(list()).toMatchObject([{ trouble: 'It is too old.' }]);
  await check();
  expect(list().every((one) => offeredAgent(one))).toBe(true);
  expect(changed).toHaveBeenCalledTimes(1);
});

test('one that was put right while fluxd was away is in order after its check', async () => {
  const known = [{ id: 'claude', own: 'large', models: [], trouble: 'It is too old.' }];
  const { list, check } = world({ checked: offers }, known);
  await check();
  expect(list()).toEqual([{ id: 'claude', own: 'large', pictures: false, ...offers }]);
});

const never = new Promise<AgentCheck>(() => {});

test.each([
  ['hangs', (): Promise<AgentCheck> => never],
  ['throws', (): Promise<AgentCheck> => Promise.reject(new Error('made up'))],
])('an agent whose check %s is told of all the same, beside the others', async (_, check) => {
  const claude: Agent = { ...scriptedAgent(() => []), check };
  const pi: Agent = scriptedAgent(() => [], { check: goodWith(offers) });
  const agents = new Map([
    ['claude', { agent: claude, ownModel: 'large' }],
    ['pi', { agent: pi, ownModel: 'large' }],
  ]);
  const both = [
    { id: 'claude', ...unchecked },
    { id: 'pi', ...unchecked, ...offers },
  ];
  const fresh = offeredAgents({ agents, known: [], changed: () => {} });
  expect(fresh.list()).toMatchObject([{ id: 'claude' }, { id: 'pi', models: [] }]);
  fresh.agents
    .get('claude')
    ?.agent.check({})
    .catch(() => {});
  await fresh.agents.get('pi')?.agent.check({});
  expect(fresh.list()).toEqual(both);
  // So is one that was installed after the box had said what it has.
  const known = [{ id: 'pi', own: 'large', ...offers }];
  expect(offeredAgents({ agents, known, changed: () => {} }).list()).toEqual(both);
});

test('one that was not looked at before a restart is heard after it, also without a version', async () => {
  const { models } = offers;
  const first = world({ checked: { models } });
  const later = world({ checked: { models } }, first.list());
  expect(later.list()).toEqual(first.list());
  await later.check();
  expect(later.list()).toMatchObject([{ id: 'claude', models }]);
  expect(later.changed).toHaveBeenCalledTimes(1);
});

test('a session without models is not undone by each check of the same version', async () => {
  const { list, check, start, changed } = world({
    checked: only('free'),
    inSession: { version: '1.0.0', models: [] },
  });
  await check();
  await start();
  await check();
  await start();
  expect(list()).toMatchObject([{ version: '1.0.0', models: [] }]);
  expect(changed).toHaveBeenCalledTimes(2);
});
