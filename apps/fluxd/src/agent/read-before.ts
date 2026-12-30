import type { Agent, AgentStart } from './agent.ts';
import { AgentGoneError } from './agent-gone-error.ts';
import { NoHistoryError } from './no-history-error.ts';

// The messages that a session to go on with has read. Nothing for one that begins. Rejects when it has
// no history, or fluxd ends meanwhile, as then nothing may be started.
export const readBefore = async (
  start: AgentStart,
  read: Agent['history'],
  signal?: AbortSignal,
): Promise<ReadonlySet<string> | undefined> => {
  const history = start.resume === true ? await read(start) : undefined;
  if (start.resume === true && !history) throw new NoHistoryError(start.session);
  if (signal?.aborted === true) throw new AgentGoneError();
  return history?.read;
};
