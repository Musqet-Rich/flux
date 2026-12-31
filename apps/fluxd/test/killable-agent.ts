import type { Agent, AgentEvent, AgentSession } from '../src/agent/agent.ts';

export interface KillableAgent {
  readonly agent: Agent;
  // The process of this session dies now, if it is between two turns. Gives back whether it did.
  readonly dieAtRest: (session: string) => boolean;
  // It opens a turn by itself and ends it, as when some of its work is over. Not if it is in one.
  readonly takeOwnTurn: (session: string) => boolean;
  // It opens a turn by itself and its process dies in that. Not if it is in one.
  readonly dieInOwnTurn: (session: string) => boolean;
  // The work that a process had running when it went.
  readonly lost: ReadonlySet<string>;
}

interface Life {
  session: AgentSession | undefined;
  readonly tell: (event: AgentEvent) => void;
  isInTurn: boolean;
  isDying: boolean;
  work: readonly string[];
}

const isResting = (life: Life | undefined): life is Life & { session: AgentSession } =>
  life?.session !== undefined && !life.isInTurn;

const born = (tell: Life['tell']): Life => ({
  session: undefined,
  tell,
  isInTurn: false,
  isDying: false,
  work: [],
});

// What a life learns from what its process says.
const learn = (life: Life, event: AgentEvent): void => {
  if (event.kind === 'turn-opened') life.isInTurn = true;
  if (event.kind === 'turn-ended') life.isInTurn = false;
  if (event.kind === 'background') life.work = event.work.map(({ id }) => id);
  if (event.kind === 'exited') life.session = undefined;
};

// The same agent, whose processes can die between two turns, as the scripted one does only within one.
// `sessionOf`: whose message this is, as an agent knows its session by an id of its own.
export const killableAgent = (agent: Agent, sessionOf: (id: string) => string): KillableAgent => {
  const lives = new Map<string, Life>();
  const lost = new Set<string>();
  const dieAtRest = (id: string): boolean => {
    const life = lives.get(id);
    if (!isResting(life)) return false;
    life.isDying = true;
    void life.session.end();
    return true;
  };
  return {
    lost,
    dieAtRest,
    takeOwnTurn: (id) => {
      const life = lives.get(id);
      if (!isResting(life)) return false;
      life.tell({ kind: 'turn-opened', by: 'agent' });
      life.tell({ kind: 'text', text: 'Some of it is over.' });
      life.tell({ kind: 'turn-ended', how: 'finished', answered: [], usage: [] });
      return true;
    },
    dieInOwnTurn: (id) => {
      const life = lives.get(id);
      if (!isResting(life)) return false;
      life.tell({ kind: 'turn-opened', by: 'agent' });
      return dieAtRest(id);
    },
    agent: {
      ...agent,
      start: async (options) => {
        const life = born(options.onEvent);
        life.session = await agent.start({
          ...options,
          onEvent: (event) => {
            if (event.kind === 'message') lives.set(sessionOf(event.id), life);
            learn(life, event);
            if (event.kind === 'exited') for (const one of life.work) lost.add(one);
            const isKilled = event.kind === 'exited' && life.isDying;
            options.onEvent(isKilled ? { ...event, how: 'died' } : event);
          },
        });
        return life.session;
      },
    },
  };
};
