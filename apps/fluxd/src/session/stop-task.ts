import type { AgentSession } from '../agent/agent.ts';
import type { Draft } from '../log/log-store.ts';
import type { SessionParts } from './session-parts.ts';
import { writeEntries } from './write-entries.ts';

// Something that takes time: first the entries are written, and only then is it done.
export interface Step {
  readonly entries: readonly Draft[];
  readonly after: () => void;
}

// Ends something the agent left running, and writes what came of it as the result of the command.
// The agent itself tells that it is gone from the list.
export const stopTask = (
  parts: SessionParts,
  session: AgentSession,
  { task, command, isOver }: { task: string; command: string; isOver: () => boolean },
): Step => {
  const stop = async (): Promise<void> => {
    const [{ status }] = await Promise.allSettled([session.stopBackground(task)]);
    if (isOver()) return;
    const result =
      status === 'fulfilled' ? { state: 'done', code: null } : { state: 'failed', code: 'agent' };
    try {
      writeEntries(parts, [{ kind: 'command.result', body: { id: command, ...result } }]);
    } catch (error) {
      parts.trouble(error);
    }
  };
  return { entries: [], after: () => void stop() };
};
