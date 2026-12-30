import type { AgentSession } from './agent.ts';

export interface TryOut {
  readonly withinMs: number;
  // Gives it up at once.
  readonly signal: AbortSignal;
}

// Asks a session that was started for a check all that Flux needs, and ends it whatever comes.
export const tryOut = async (
  session: AgentSession,
  askAll: (session: AgentSession) => Promise<void>,
  { withinMs, signal }: TryOut,
): Promise<void> => {
  const end = (): void => {
    void session.end();
  };
  const late = setTimeout(end, withinMs);
  signal.addEventListener('abort', end);
  try {
    // It may have come while the session started.
    signal.throwIfAborted();
    await askAll(session);
  } finally {
    clearTimeout(late);
    signal.removeEventListener('abort', end);
    await session.end();
  }
};
