import type { ToolAnswer } from '../src/agent/agent.ts';
import type { HandRepos } from './hand-repos.ts';
import { openWorld, type OpenWorld, type Role } from './open-world.ts';
import type { BoxOptions, RunningBox } from './start-box.ts';

export interface OrderWorld extends Pick<OpenWorld, 'box' | 'team' | 'manager'> {
  readonly send: (input: object, id?: string, isSubagent?: boolean) => Promise<ToolAnswer>;
  readonly update: (input: object, id?: string, isSubagent?: boolean) => Promise<ToolAnswer>;
  readonly read: OrderWorld['send'];
  // Any other tool of Flux.
  readonly call: (tool: string, input: object, isSubagent?: boolean) => Promise<ToolAnswer>;
  readonly hand: HandRepos;
  // One below another, that has had nothing yet. Gives back its id.
  readonly under: (name: string, reportsTo?: string) => string;
  // The same, and it is in the middle of a turn that never ends.
  readonly busy: (name: string) => Promise<string>;
  // The orders of the manager as they stand in the log.
  readonly orders: () => string[];
}

// What a session was given, by the message as it was written.
export const givenTo = ({ bodies }: RunningBox, session: string): string[] =>
  bodies('msg.user', session).map(({ text }) => text);

// A box with a manager in the middle of a turn, that gives orders.
export const orderWorld = async (
  role: Role = 'lead',
  options: BoxOptions = {},
): Promise<OrderWorld> => {
  const { box, team, manager, starts, ...hand } = await openWorld(role, options);
  const own = role === 'director' ? 'director' : manager;
  const callOf =
    (tool: string): OrderWorld['send'] =>
    (input, id, isSubagent = false) => {
      const answer = starts[0]?.tools?.call(tool, input, isSubagent, id);
      return answer ?? Promise.reject(new TypeError('it has no tools'));
    };
  return {
    box,
    team,
    manager,
    hand,
    send: callOf('flux_send'),
    update: callOf('flux_update'),
    read: callOf('flux_read'),
    call: (tool, input, isSubagent) => callOf(tool)(input, undefined, isSubagent),
    under: (name, reportsTo = own) => {
      const session = team.add(name, reportsTo);
      box.store.append([
        { kind: 'session.state', session, term: 1, body: { run: 'finished', doing: 'none' } },
      ]);
      return session;
    },
    busy: async (name) => {
      const { session } = box.open('go', { title: name, reportsTo: own });
      await box.until(() => box.bodies('msg.agent', session).length > 0);
      return session;
    },
    orders: () =>
      box
        .bodies('command')
        .filter(({ by }) => by === `session:${manager}`)
        .map(({ to }) => to),
  };
};
