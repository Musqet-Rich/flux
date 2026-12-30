import type { AgentStart } from '../agent.ts';
import { holdEvents } from '../hold-events.ts';
import { readBefore } from '../read-before.ts';
import { readyInTime } from '../ready-in-time.ts';
import { givenMessages } from './given-messages.ts';
import { piFiles } from './pi-files.ts';
import { piHistory } from './pi-history.ts';
import { PiSession } from './pi-session.ts';
import { startPi } from './start-pi.ts';

export interface PiOptions {
  // The installed program.
  readonly program: string;
  // Where the histories of Flux's sessions with Pi are kept.
  readonly histories: string;
  // See `privateFolder`.
  readonly privateFolder: string;
  readonly log: (text: string) => void;
  // Of the program, if it is known.
  readonly version?: string | undefined;
  readonly readyWithinMs?: number;
  readonly stopWithinMs?: number;
  // Fluxd ends: one that is not ready yet is ended at once, and none is started.
  readonly signal?: AbortSignal;
}

// Starts Pi and resolves once it is ready for a message.
export const runPi = async (start: AgentStart, options: PiOptions): Promise<PiSession> => {
  const { histories, log, signal, version, stopWithinMs = 10_000 } = options;
  const files = piFiles(histories, start.session);
  const given = givenMessages(files.given);
  const read = await readBefore(start, (place) => piHistory(histories, place), signal);
  const { emit, release } = holdEvents(start.onEvent);
  const process = await startPi({
    ...options,
    start,
    files,
    // Nothing is read from the process before the next line has run.
    onMessage: (message) => {
      session.hear(message);
    },
  });
  const session: PiSession = new PiSession({
    process,
    read,
    given,
    emit,
    log,
    version,
    stopWithinMs,
    start,
  });
  await readyInTime(process, () => session.ready(), options);
  setImmediate(release);
  return session;
};
