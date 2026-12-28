import type { AgentEvent, AgentHistory, AgentSession } from '../agent/agent.ts';
import type { SessionLog } from './session-log.ts';
import { sessionNames } from './session-names.ts';
import type { AgentHere, SessionParts } from './session-parts.ts';
import { startAgent } from './start-agent.ts';

// What an earlier process still says is known by this and left alone.
interface Run {
  session?: AgentSession;
}

// The one process that the agent of a session has at a time.
export class AgentProcess {
  readonly #parts: SessionParts;
  readonly #here: AgentHere;
  readonly #log: SessionLog;
  readonly #hear: (event: AgentEvent) => void;
  #run: Run | undefined;
  // Whether a turn has ended in the history that it has, so that it cannot lack one.
  #hasHistory = false;

  constructor(
    parts: SessionParts,
    here: AgentHere,
    log: SessionLog,
    hear: (event: AgentEvent) => void,
  ) {
    this.#parts = parts;
    this.#here = here;
    this.#log = log;
    this.#hear = hear;
  }

  get session(): AgentSession | undefined {
    return this.#run?.session;
  }

  get isRunning(): boolean {
    return this.#run !== undefined;
  }

  // To be called before a turn is written. An earlier fluxd may have left word of one that ended in
  // the history: that turn, or the size of the context, which is noted only after one.
  expectHistory(): void {
    const { turn, context } = this.#log.state() ?? {};
    const hadTurn = ['finished', 'stopped', 'out'].includes(turn?.how ?? '');
    this.#hasHistory ||= hadTurn || typeof context === 'number';
  }

  // A turn has ended in it, so its history is there from now on.
  turnEnded(): void {
    this.#hasHistory = true;
  }

  // Nothing if it was let go of meanwhile. `isLost`: its history of this session is gone.
  async start(): Promise<{ session: AgentSession; isLost: boolean } | undefined> {
    const run: Run = {};
    this.#run = run;
    const { process, isNew } = await startAgent(this.#parts, this.#here, this.#log, (event) => {
      if (this.#run !== run) return;
      if (event.kind === 'exited') this.#run = undefined;
      this.#hear(event);
    });
    if (this.#run !== run) {
      await process.end();
      return undefined;
    }
    run.session = process;
    const isLost = isNew && this.#hasHistory;
    this.#hasHistory = !isNew;
    return { session: process, isLost };
  }

  // Nothing if it does not say, or is gone by then.
  async contextSize(): Promise<number | undefined> {
    const { session } = this;
    const [answer] = await Promise.allSettled([session?.contextSize()]);
    if (session !== this.session || answer.status === 'rejected') return undefined;
    const size = answer.value?.size;
    // One that is no count is no size, and the log would refuse it.
    return Number.isSafeInteger(size) ? size : undefined;
  }

  // From here on, nothing it says counts.
  letGo(): AgentSession | undefined {
    const session = this.#run?.session;
    this.#run = undefined;
    return session;
  }

  // To be asked once the process is gone. Nothing if it has none, and need not have one yet. One
  // that cannot be looked at, or that should be there and is not, says nothing about any message
  // (4-session-life, 3.2).
  async history(): Promise<AgentHistory | undefined> {
    const place = { ...this.#parts.signIn(), session: sessionNames.forAgent(this.#log.session) };
    try {
      const history = await this.#here.agent.history(place);
      this.#hasHistory ||= (history?.read.size ?? 0) > 0;
      if (history || !this.#hasHistory) return history;
    } catch {
      // As with one that is gone.
    }
    return { read: new Set(), doubtful: true };
  }
}
