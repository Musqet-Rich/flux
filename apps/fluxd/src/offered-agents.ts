import type { OfferedAgent, TestedWith } from '@flux/protocol';
import { offeredAgent } from '@flux/protocol';

import type { Agent, AgentOffers } from './agent/agent.ts';
import type { AgentHere } from './session/session-parts.ts';
import { unusableAgents } from './unusable-agents.ts';

type Agents = ReadonlyMap<string, AgentHere | undefined>;

export interface OfferedAgentsOptions {
  // By name.
  agents: Agents;
  // What this box said last, maybe before a restart.
  known: readonly OfferedAgent[];
  // The list is another one now.
  changed: () => void;
}

export interface OfferedAgents {
  // The same agents, which are listened to.
  agents: Agents;
  // All that are installed here, also before they were looked at: an app takes one that is not listed
  // for one that is not installed.
  list: () => OfferedAgent[];
}

// By what this release knows, as the version may be from before an update of fluxd.
const testedOf = ({ testedWith }: Agent, { version }: AgentOffers): TestedWith | undefined =>
  typeof version === 'string' ? testedWith?.(version) : undefined;

// One can have no models at all for somebody who is not signed in. Then those of its last session stay.
const asNobody = (offers: AgentOffers, last: AgentOffers | undefined): AgentOffers =>
  offers.models.length > 0 ? offers : { ...offers, models: last?.models ?? [] };

// As it is told of an agent that is here. It has no models until it is known what it offers.
const told = (
  { id, agent, ownModel: own }: AgentHere & { id: string },
  offers: AgentOffers | undefined,
  trouble: string | undefined,
): OfferedAgent => {
  const is = { id, own, pictures: agent.features.pictures !== undefined };
  if (trouble !== undefined) return { ...is, trouble, models: offers?.models ?? [] };
  if (!offers) return { ...is, models: [] };
  const tested = testedOf(agent, offers);
  return { ...is, ...offers, ...(tested && { tested }) };
};

// What the agents of this box let a person choose, as they list it themselves, for its `box.info`.
export const offeredAgents = ({ agents, known, changed }: OfferedAgentsOptions): OfferedAgents => {
  const offered = new Map<string, AgentOffers>(
    known.map(({ id, version, models }) => [id, { version, models }]),
  );
  const note = (id: string, { version, models }: AgentOffers): void => {
    const offers = { ...(typeof version === 'string' && { version }), models };
    // What the log would refuse is not told, as this box writes nothing without its `box.info`.
    if (!offeredAgent({ id, ...offers })) return;
    const before = JSON.stringify(offered.get(id));
    offered.set(id, offers);
    if (JSON.stringify(offers) !== before) changed();
  };
  const unusable = unusableAgents(known, changed);
  const listen = (id: string, agent: Agent): Agent => ({
    ...agent,
    // It lists what somebody gets who is not signed in, and an account can have other models. So a
    // session knows better, until the agent is another version. One with neither models nor a version may
    // never have been looked at, as the box was stopped before.
    check: async (env) => {
      const check = await agent.check(env);
      if (check.usable && check.offers) {
        const last = offered.get(id);
        const isNew = last?.models.length === 0 && typeof last.version !== 'string';
        const isOld = !last || isNew || last.version !== check.offers.version;
        if (isOld) note(id, asNobody(check.offers, last));
      }
      return check;
    },
    start: async (start) => {
      const session = await agent.start(start);
      note(id, session.offers);
      return session;
    },
  });
  const heard = (id: string, agent: Agent): Agent => unusable.listen(id, listen(id, agent));
  return {
    agents: new Map(
      [...agents].map(([id, here]) => [id, here && { ...here, agent: heard(id, here.agent) }]),
    ),
    list: () =>
      [...agents].flatMap(([id, one]) =>
        one ? [told({ id, ...one }, offered.get(id), unusable.why(id))] : [],
      ),
  };
};
