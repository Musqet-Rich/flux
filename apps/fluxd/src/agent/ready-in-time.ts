import { AgentGoneError } from './agent-gone-error.ts';
import type { JsonProcess } from './json-process.ts';

export interface ReadyInTime {
  readonly log: (text: string) => void;
  readonly readyWithinMs?: number;
  // Fluxd ends: one that is not ready yet is ended at once.
  readonly signal?: AbortSignal;
}

// Resolves once the agent is ready for a message, and ends it if that takes too long or fluxd ends.
export const readyInTime = async (
  process: JsonProcess,
  ready: () => Promise<void>,
  { log, readyWithinMs = 30_000, signal }: ReadyInTime,
): Promise<void> => {
  const giveUp = (): void => {
    void process.end();
  };
  const late = setTimeout(() => {
    log('it was not ready in time');
    giveUp();
  }, readyWithinMs);
  signal?.addEventListener('abort', giveUp);
  try {
    // It may have come while the process was started.
    signal?.throwIfAborted();
    await ready();
  } catch {
    await process.end();
    throw new AgentGoneError();
  } finally {
    clearTimeout(late);
    signal?.removeEventListener('abort', giveUp);
  }
};
