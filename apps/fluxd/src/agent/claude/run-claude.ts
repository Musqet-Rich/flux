import type { AgentEvent, AgentStart } from '../agent.ts';
import { AgentGoneError } from '../agent-gone-error.ts';
import { NoHistoryError } from '../no-history-error.ts';
import { agreedSource } from './agreed-source.ts';
import type { Box } from './box.ts';
import { claudeHistory } from './claude-history.ts';
import { ClaudeSession } from './claude-session.ts';
import { startClaude } from './start-claude.ts';

export interface ClaudeOptions {
  // The installed program.
  readonly program: string;
  readonly box: Box;
  // See `privateFolder`.
  readonly privateFolder: string;
  readonly log: (text: string) => void;
  readonly readyWithinMs?: number;
  readonly stopWithinMs?: number;
  // Fluxd ends: one that is not ready yet is ended at once, and none is started.
  readonly signal?: AbortSignal;
}

interface HeldEvents {
  readonly emit: (event: AgentEvent) => void;
  readonly release: () => void;
}

// Keeps events back until whoever starts the session has it in hand.
const holdEvents = (onEvent: (event: AgentEvent) => void): HeldEvents => {
  const held: AgentEvent[] = [];
  let free = false;
  return {
    emit: (event) => {
      if (free) onEvent(event);
      else held.push(event);
    },
    release: () => {
      // One that comes while these are handed on joins the end of the list, so it keeps its place.
      for (const event of held) onEvent(event);
      free = true;
    },
  };
};

const readBefore = async (start: AgentStart): Promise<ReadonlySet<string> | undefined> => {
  if (start.resume !== true) return undefined;
  const history = await claudeHistory.read(start);
  if (!history) throw new NoHistoryError(start.session);
  return history.read;
};

// Starts Claude and resolves once it is ready for a message.
export const runClaude = async (
  start: AgentStart,
  options: ClaudeOptions,
  asNobody = false,
): Promise<ClaudeSession> => {
  const { log, readyWithinMs = 30_000, stopWithinMs = 10_000, signal } = options;
  const { session: id } = start;
  const read = await readBefore(start);
  if (signal?.aborted === true) throw new AgentGoneError();
  const { emit, release } = holdEvents(start.onEvent);
  const { process, settingsRead } = await startClaude({
    ...options,
    start,
    asNobody,
    // Nothing is read from the process before the next line has run.
    onMessage: (message) => {
      session.hear(message);
    },
  });
  const session: ClaudeSession = new ClaudeSession({
    id,
    process,
    read,
    agreed: agreedSource(start.agreed),
    emit,
    log,
    stopWithinMs,
  });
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
    await session.ready(settingsRead);
  } catch {
    await process.end();
    throw new AgentGoneError();
  } finally {
    clearTimeout(late);
    signal?.removeEventListener('abort', giveUp);
  }
  setImmediate(release);
  return session;
};
