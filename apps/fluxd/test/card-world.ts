import type { AgentEvent, AgentStart } from '../src/agent/agent.ts';
import { ended, type HandAgent, handAgent } from './hand-agent.ts';
import { runningBox } from './running-box.ts';
import type { RunningBox } from './start-box.ts';
import { teamIn, type TeamWorld } from './team-world.ts';

type Mode = 'steer' | 'queue';

export interface CardWorld extends Omit<TeamWorld, 'log'> {
  readonly box: RunningBox;
  readonly hand: HandAgent;
  // The one that is looked at. It has had nothing yet.
  readonly session: string;
  // Sends one, as this session if it is named and else as the operator. Gives back what the agent got.
  // Its turn runs from then on.
  readonly begin: (text: string, by?: string) => Promise<string>;
  // The same for a turn that runs already.
  readonly steer: (text: string, by?: string) => Promise<string>;
  readonly end: () => void;
  // Both, one after the other.
  readonly say: (text: string, by?: string) => Promise<string>;
  // What its agent was started with, the last time.
  readonly started: () => AgentStart | undefined;
  // What the agent is told when it asks right after it compacted. Empty if that is nothing.
  readonly asks: () => string;
  readonly compacted: (after: number) => void;
  readonly set: (instructions: string) => void;
  readonly title: (session: string, title: string) => void;
  readonly notes: () => string[];
}

const writes = ({ append }: RunningBox['store']): Pick<CardWorld, 'set' | 'title'> => ({
  set: (value) => {
    append([{ kind: 'setting', body: { name: 'instructions', value } }]);
  },
  title: (session, value) => {
    append([{ kind: 'session.mark', session, body: { name: 'title', value } }]);
  },
});

const read = (id: string): AgentEvent[] => [
  { kind: 'turn-opened', by: 'message' },
  { kind: 'message', id, state: 'read' },
];

const handBox = async (): Promise<
  Pick<CardWorld, 'box' | 'hand'> & { starts: readonly AgentStart[] }
> => {
  const starts: AgentStart[] = [];
  // What it has read, by the id of its history. It keeps that, as a change of role starts it anew.
  const histories = new Map<string, Set<string>>();
  const hand = handAgent({
    send: ({ id }) => {
      const of = starts.at(-1)?.session ?? '';
      histories.set(of, new Set(histories.get(of)).add(id));
      return 'given';
    },
  });
  const box = await runningBox({
    ...hand.agent,
    history: ({ session }) => {
      const known = histories.get(session);
      return Promise.resolve(known && { read: known, doubtful: false });
    },
    start: (options) => {
      starts.push(options);
      return hand.agent.start(options);
    },
  });
  return { hand, starts, box };
};

// A session that reports to nobody, or to whom `reportsTo` says, with an agent that says nothing by itself.
export const cardWorld = async (
  reportsTo?: (team: Omit<TeamWorld, 'log'>) => string,
): Promise<CardWorld> => {
  const { hand, starts, box } = await handBox();
  const team = teamIn(box.store);
  const session = team.add('mine', reportsTo?.(team));
  box.store.append([
    { kind: 'session.state', session, term: 1, body: { run: 'finished', doing: 'none' } },
  ]);
  let running: string[] = [];
  const send = async (text: string, mode: Mode, by?: string): Promise<string> => {
    const count = hand.given.length + 1;
    const sender = by === undefined ? {} : { by: `session:${by}`, term: 1 };
    const args = { message: { text }, mode };
    running.push(box.command('session.send', args, { to: session, ...sender }));
    await hand.gave(count);
    return hand.given.at(-1)?.text ?? '';
  };
  const begin = async (text: string, by?: string): Promise<string> => {
    running = [];
    const got = await send(text, 'queue', by);
    hand.tell(...running.flatMap((id) => read(id)));
    return got;
  };
  const end = (): void => {
    hand.tell(ended(running));
  };
  return {
    ...team,
    box,
    hand,
    session,
    begin,
    end,
    steer: (text, by) => send(text, 'steer', by),
    say: async (text, by) => {
      const got = await begin(text, by);
      end();
      return got;
    },
    started: () => starts.at(-1),
    asks: () => starts.at(-1)?.afterCompact?.(10_000) ?? '',
    compacted: (after) => {
      hand.tell({ kind: 'compacted', before: 200_000, after });
    },
    ...writes(box.store),
    notes: () => box.bodies('note', session).map(({ text }) => text),
  };
};
