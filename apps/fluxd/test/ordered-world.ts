import type { Message } from '@flux/protocol';

import { type AFile, putFile } from './a-file.ts';
import { ended, type HandAgent, handAgent } from './hand-agent.ts';
import { managedIn } from './managed-in.ts';
import { runningBox } from './running-box.ts';
import type { RunningBox } from './start-box.ts';

type Sends = (message: Message, mode?: 'steer' | 'queue') => string;

export interface OrderedWorld extends HandAgent {
  readonly box: RunningBox;
  readonly session: string;
  readonly operator: Sends;
  readonly lead: Sends;
  // It has come, whole.
  readonly comes: (file: AFile) => void;
  readonly pass: (time: number) => void;
  // The turn that runs is over, all of it read.
  readonly over: () => void;
  // What the agent was given, by the first line that somebody wrote.
  readonly told: () => string[];
}

// A Builder in its first turn, by an order of its Lead. The test says what its agent does.
export const orderedWorld = async (): Promise<OrderedWorld> => {
  let time = 1000;
  const hand = handAgent();
  const box = await runningBox(hand.agent, { now: () => time });
  const { session, lead, order } = managedIn(box);
  const sends =
    (by: object): Sends =>
    (message, mode = 'queue') =>
      box.command('session.send', { message, mode }, { to: session, ...by });
  order('begin');
  await hand.gave(1);
  return {
    ...hand,
    box,
    session,
    operator: sends({}),
    lead: sends({ by: `session:${lead}`, term: 1 }),
    comes: (file) => {
      putFile(box.attachments, file);
      box.sessions.look();
    },
    pass: (more) => {
      time += more;
      box.sessions.look();
    },
    over: () => {
      const read = hand.given.map(({ id }) => id);
      hand.tell(
        { kind: 'turn-opened', by: 'message' },
        ...read.map((id) => ({ kind: 'message', id, state: 'read' }) as const),
        ended(read),
      );
    },
    told: () =>
      hand.given.map(({ id }) => {
        const all = box.bodies('msg.user', session);
        return all.find((one) => one.id === id)?.text ?? '';
      }),
  };
};
