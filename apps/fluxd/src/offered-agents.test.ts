import type { OfferedAgent, TestedWith } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { offers } from '../test/choosy-agent.ts';
import { open } from '../test/running-agent.ts';
import type { Agent, AgentCheck, AgentOffers } from './agent/agent.ts';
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

// `checked`: what its check lists. `inSession`: what a session lists.
const world = (
  { checked, inSession = offers }: { checked?: AgentOffers | undefined; inSession?: AgentOffers },
  known: readonly OfferedAgent[] = [],
): World => {
  const check: AgentCheck = {
    usable: true,
    version: '1.0.0',
    tested: true,
    ...(checked && { offers: checked }),
  };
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

test('until an agent has said what it has, nothing is told of it', async () => {
  const { list, check, changed } = world({ checked: offers });
  expect(list()).toBeUndefined();
  await expect(check()).resolves.toMatchObject({ usable: true });
  expect(list()).toEqual([{ id: 'claude', own: 'large', ...offers }]);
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

test('one that is not installed any more is not told of', () => {
  const known = [{ id: 'claude', own: 'large', ...offers }];
  const all = offeredAgents({ agents: new Map([['claude', undefined]]), known, changed: () => {} });
  expect(all.list()).toEqual([]);
  expect(all.agents.get('claude')).toBeUndefined();
});

test('a check that lists nothing, or what the log would refuse, changes nothing', async () => {
  const none = world({});
  await none.check();
  expect(none.list()).toBeUndefined();
  const odd = world({ checked: only('') });
  await odd.check();
  expect(odd.list()).toBeUndefined();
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
