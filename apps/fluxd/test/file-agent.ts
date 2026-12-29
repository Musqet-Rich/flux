import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Agent, AgentHistory } from '../src/agent/agent.ts';
import type { Script } from '../src/agent/script.ts';
import { scriptedAgent } from '../src/agent/scripted-agent.ts';

export interface FileAgent {
  readonly agent: Agent;
  // The texts of all messages that any process of it has read, in order.
  readonly read: () => string[];
}

const linesOf = (file: string): string[] =>
  existsSync(file) ? readFileSync(file, 'utf8').split('\n').slice(0, -1) : [];

// A scripted agent that keeps its histories in this folder, so they outlive the program it runs
// in. A message it is given again it reads again: nothing but fluxd keeps it from that.
export const fileAgent = (folder: string, script: Script): FileAgent => {
  const texts = join(folder, 'read');
  const fileOf = (session: string): string => join(folder, `history-${session}`);
  const history = (session: string): AgentHistory | undefined =>
    existsSync(fileOf(session))
      ? { read: new Set(linesOf(fileOf(session))), doubtful: false }
      : undefined;
  const start: Agent['start'] = (options) => {
    const { session, onEvent } = options;
    appendFileSync(fileOf(session), '');
    // Its own memory is new each time.
    const inner = scriptedAgent((messages) => {
      for (const { id, text } of messages) {
        appendFileSync(fileOf(session), `${id}\n`);
        appendFileSync(texts, `${text}\n`);
      }
      return script(messages);
    });
    return inner.start({ ...options, resume: false, onEvent });
  };
  return {
    agent: {
      ...scriptedAgent(() => []),
      start,
      history: ({ session }) => Promise.resolve(history(session)),
    },
    read: () => linesOf(texts),
  };
};
