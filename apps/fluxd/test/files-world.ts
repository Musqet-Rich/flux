import type { Message } from '@flux/protocol';

import type { AgentEvent } from '../src/agent/agent.ts';
import { type AFile, putFile } from './a-file.ts';
import { ended, type HandAgent } from './hand-agent.ts';
import { pictureAgent } from './picture-agent.ts';
import { runningBox } from './running-box.ts';
import type { RunningBox } from './start-box.ts';

const opened: AgentEvent = { kind: 'turn-opened', by: 'message' };

export interface FilesWorld extends HandAgent {
  readonly box: RunningBox;
  readonly session: string;
  readonly send: (message: Message, mode?: 'steer' | 'queue') => string;
  // It has come, whole.
  readonly comes: (file: AFile) => void;
  readonly pass: (time: number) => void;
  // What the agent was given, by the first line of each.
  readonly firstLines: () => string[];
  // The turn that runs is over, all of it read.
  readonly over: () => void;
  readonly notes: () => string[];
}

// A session that is opened with this message. No turn of it has ended.
export const filesWorld = async (message: Message): Promise<FilesWorld> => {
  let time = 1000;
  const hand = pictureAgent();
  const box = await runningBox(hand.agent, { now: () => time });
  const { session } = box.open('', { message });
  return {
    ...hand,
    box,
    session,
    send: (sent, mode = 'queue') =>
      box.command('session.send', { message: sent, mode }, { to: session }),
    comes: (file) => {
      putFile(box.attachments, file);
      box.sessions.look();
    },
    pass: (more) => {
      time += more;
      box.sessions.look();
    },
    firstLines: () => hand.given.map(({ text }) => text.split('\n')[0] ?? ''),
    over: () => {
      const ids = hand.given.map(({ id }) => id);
      const read = ids.map((id): AgentEvent => ({ kind: 'message', id, state: 'read' }));
      hand.tell(opened, ...read, ended(ids));
    },
    notes: () => box.bodies('note', session).map(({ text }) => text),
  };
};
