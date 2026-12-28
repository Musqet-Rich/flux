import type { Agent, AgentEvent, AgentStart } from '../agent.ts';
import { AgentGoneError } from '../agent-gone-error.ts';
import { NoHistoryError } from '../no-history-error.ts';
import { SessionRunningError } from '../session-running-error.ts';
import { checkClaude } from './check-claude.ts';
import { claudeHistory } from './claude-history.ts';
import { ClaudeSession } from './claude-session.ts';
import { startClaude } from './start-claude.ts';

export interface ClaudeAgentOptions {
  // The installed program.
  readonly program: string;
  // See `StartClaude`.
  readonly boxKey: Uint8Array;
  // See `privateFolder`.
  readonly privateFolder: string;
  readonly log: (text: string) => void;
  readonly readyWithinMs?: number;
  readonly stopWithinMs?: number;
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

const run = async (
  start: AgentStart,
  {
    program,
    boxKey,
    privateFolder,
    log,
    readyWithinMs = 30_000,
    stopWithinMs = 10_000,
  }: ClaudeAgentOptions,
): Promise<ClaudeSession> => {
  const { session: id } = start;
  const read = await readBefore(start);
  const { emit, release } = holdEvents(start.onEvent);
  const { process, settingsRead } = await startClaude({
    program,
    start,
    boxKey,
    privateFolder,
    log,
    // Nothing is read from the process before the next line has run.
    onMessage: (message) => {
      session.hear(message);
    },
  });
  const session: ClaudeSession = new ClaudeSession({ id, process, read, emit, log, stopWithinMs });
  const late = setTimeout(() => {
    log('it was not ready in time');
    void process.end();
  }, readyWithinMs);
  try {
    await session.ready(settingsRead);
  } catch {
    await process.end();
    throw new AgentGoneError();
  } finally {
    clearTimeout(late);
  }
  setImmediate(release);
  return session;
};

// The installed Claude Code, run directly.
export const claudeAgent = (options: ClaudeAgentOptions): Omit<Agent, 'signIn'> => {
  // The sessions whose process is not gone yet.
  const running = new Set<string>();

  return {
    features: { steer: true, compact: true, permissionQuestions: true },
    check: (env) =>
      checkClaude({
        program: options.program,
        privateFolder: options.privateFolder,
        env,
        start: (start) => run(start, options),
        withinMs: options.readyWithinMs ?? 30_000,
        log: options.log,
      }),
    start: async (start) => {
      const id = start.session;
      if (running.has(id)) throw new SessionRunningError(id);
      running.add(id);
      try {
        const session = await run(start, options);
        void session.gone.then(() => running.delete(id));
        return session;
      } catch (error) {
        running.delete(id);
        throw error;
      }
    },
    history: (place) => claudeHistory.read(place),
    renewHistory: claudeHistory.renew,
  };
};
