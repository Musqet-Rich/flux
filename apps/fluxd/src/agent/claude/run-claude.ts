import type { AgentStart } from '../agent.ts';
import { holdEvents } from '../hold-events.ts';
import { readBefore } from '../read-before.ts';
import { readyInTime } from '../ready-in-time.ts';
import { agreedSource } from './agreed-source.ts';
import type { Box } from './box.ts';
import { claudeHistory } from './claude-history.ts';
import { ClaudeSession } from './claude-session.ts';
import { type CompactMargin, compactMargin } from './compact-margin.ts';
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
  // Left out, it goes by what is known of the versions that Flux was tried with.
  readonly margin?: CompactMargin;
  // Fluxd ends: one that is not ready yet is ended at once, and none is started.
  readonly signal?: AbortSignal;
}

// Starts Claude and resolves once it is ready for a message.
export const runClaude = async (
  start: AgentStart,
  options: ClaudeOptions,
  asNobody = false,
): Promise<ClaudeSession> => {
  const { log, stopWithinMs = 10_000, signal, margin = compactMargin() } = options;
  const read = await readBefore(start, claudeHistory.read, signal);
  const { compactAt } = start;
  const window = compactAt === undefined ? undefined : compactAt + margin.below();
  const { emit, release } = holdEvents(start.onEvent);
  const started = await startClaude({
    ...options,
    start,
    asNobody,
    window,
    // Nothing is read from the process before the next line has run.
    onMessage: (message) => {
      session.hear(message);
    },
  });
  const session: ClaudeSession = new ClaudeSession({
    id: start.session,
    process: started.process,
    read,
    agreed: agreedSource(start.agreed),
    emit,
    log,
    stopWithinMs,
    start,
    givenWindow: window,
    margin,
  });
  await readyInTime(started.process, () => session.ready(started.settingsRead), options);
  setImmediate(release);
  return session;
};
