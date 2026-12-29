import type { Agent, AgentOffers, AgentSession } from '../src/agent/agent.ts';
import { AgentRefusedError } from '../src/agent/agent-refused-error.ts';
import type { Script } from '../src/agent/script.ts';
import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import { bell } from './bell.ts';

export interface ChoosyAgent {
  readonly agent: Agent;
  // What was asked of it, in order: `start large high`, `model small`, `effort null`, `send`.
  readonly asked: string[];
  // Until the list above has this many.
  readonly hasAsked: (count: number) => Promise<void>;
  // Models that what its sessions hold does not fit into, and what it refuses though it lists it.
  readonly tooSmall: Set<string>;
  readonly refuses: Set<string>;
  // It answers to these only once their promise resolves.
  readonly slow: Map<string, Promise<void>>;
}

export const offers: AgentOffers = {
  version: '1.0.0',
  models: [
    { id: 'large', name: 'Large', runs: 'large-1', efforts: ['low', 'high'] },
    { id: 'middle', name: 'Middle', runs: 'middle-1', efforts: ['low', 'high', 'max'] },
    { id: 'small', name: 'Small', runs: 'small-1', efforts: [] },
  ],
};

// A scripted agent with some models to choose from.
export const choosyAgent = (script: Script, offered: AgentOffers = offers): ChoosyAgent => {
  const asked: string[] = [];
  const tooSmall = new Set<string>();
  const refuses = new Set<string>();
  const slow = new Map<string, Promise<void>>();
  const { ring, until } = bell();
  const note = (what: string): void => {
    asked.push(what);
    ring();
  };
  const ask = async (what: string): Promise<void> => {
    note(what);
    if (slow.has(what)) await slow.get(what);
    if (refuses.has(what)) throw new AgentRefusedError('made up');
  };
  const inner = scriptedAgent(script, { offers: offered });
  const start: Agent['start'] = async (options) => {
    note(`start ${options.model} ${options.effort ?? 'null'}`);
    const session = await inner.start(options);
    const send: AgentSession['send'] = session.send.bind(session);
    return Object.assign(session, {
      send: (message) => {
        note('send');
        return send(message);
      },
      setModel: async (model) => {
        await ask(`model ${model}`);
        return tooSmall.has(model) ? 'too-large' : 'set';
      },
      setEffort: (effort) => ask(`effort ${String(effort)}`),
    } satisfies Partial<AgentSession>);
  };
  const hasAsked = (count: number): Promise<void> => until(() => asked.length >= count);
  return { agent: { ...inner, start }, asked, hasAsked, tooSmall, refuses, slow };
};
