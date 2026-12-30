import type { InboxPlace } from '@flux/protocol';

import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import type { Agent } from '../src/agent/agent.ts';
import { byText } from './by-text.ts';
import { drafts } from './drafts.ts';
import { rounds } from './rounds.ts';
import { never, say } from './running-agent.ts';
import { runningBox } from './running-box.ts';
import type { RunningBox } from './start-box.ts';
import { watchedAgent } from './watched-agent.ts';

export interface SettledWorld {
  readonly box: RunningBox;
  readonly session: string;
  // How many agents run now.
  readonly running: () => number;
  // The sessions of which what an agent had left was ended, each time.
  readonly ended: string[];
  // Where the operator puts it. Nobody looks at that before `look`.
  readonly place: (place: InboxPlace['place']) => void;
  readonly look: () => Promise<void>;
  // Of the message "work", until which its turn goes on.
  readonly endWork: () => void;
  readonly pass: (time: number) => void;
  // A message that is held.
  readonly hold: (id: string) => void;
  // This fluxd is gone, and the next one starts.
  readonly again: () => Promise<RunningBox>;
}

const agentThat = (work: Promise<void>): Agent => {
  const works = { do: 'wait', until: work } as const;
  return scriptedAgent(
    byText({
      begin: [{ do: 'background', id: 'b1', until: never, reply: [] }, say('It runs.')],
      plain: [say('Done.')],
      ask: [say('Shall I go on?')],
      work: [works, say('Done.')],
      'work, then ask': [works, say('Shall I go on?')],
    }),
  );
};

// A session that has done its first message, which left something running, or `plain`, or asks: `ask`.
export const settledWorld = async (first = 'begin'): Promise<SettledWorld> => {
  let time = 1000;
  const now = (): number => time;
  const work = Promise.withResolvers<void>();
  const { watched, running } = watchedAgent(agentThat(work.promise));
  const ended: string[] = [];
  const options = {
    now,
    endLeftovers: (one: string): Promise<void> => {
      ended.push(one);
      return Promise.resolve();
    },
  };
  const box = await runningBox(watched, options);
  const { session } = box.open(first);
  await box.turns(session, 1);
  return {
    box,
    session,
    running,
    ended,
    place: (place) => {
      const value = { place, turn: box.state(session)?.turn?.id ?? null, at: now() };
      box.store.append([{ kind: 'session.mark', session, body: { name: 'place', value } }]);
    },
    look: async () => {
      box.sessions.look();
      await rounds();
    },
    endWork: work.resolve,
    pass: (more) => {
      time += more;
    },
    hold: (id) => {
      box.store.append([drafts.queued(session, id, { status: 'held' })]);
    },
    again: async () => {
      await box.sessions.close();
      return runningBox(watched, { ...options, in: box.folder });
    },
  };
};
