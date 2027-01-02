import type { AgentEvent } from '../agent/agent.ts';
import { EntryRefusedError } from '../log/entry-refused-error.ts';
import type { AgentProcess } from './agent-process.ts';
import type { CompactStep } from './compact-step.ts';
import type { CurrentTurn } from './current-turn.ts';
import type { ModelChoice } from './model-choice.ts';
import type { SessionParts } from './session-parts.ts';

export interface AgentEventsParts {
  readonly parts: Pick<SessionParts, 'trouble'>;
  readonly current: CurrentTurn;
  readonly process: AgentProcess;
  readonly choice: ModelChoice;
  readonly compacting: CompactStep;
  // Gives the turn that runs what waits for it.
  readonly steer: () => Promise<void> | undefined;
  // Tells the turn that runs of an update that is about to cut it, if a tool of it runs.
  readonly warn: () => Promise<void> | undefined;
  // Has the agent stop its turn.
  readonly halt: () => Promise<void>;
  // Closes a turn that the agent does not close itself.
  readonly cut: (how: 'cut' | 'failed' | 'stopped', text: string) => Promise<void>;
  // The next step may be due.
  readonly next: () => void;
  // What the agent did could not be written.
  readonly giveUp: (error: unknown) => void;
  // The session ends no sooner than this.
  readonly alsoWait: (other: Promise<void> | undefined) => void;
}

const noPermission = 'Nobody can be asked for permission here. Ask in the chat, and end your turn.';

// What the agent of a session says, and what becomes of it. Each is dealt with in one go.
export class AgentEvents {
  readonly #its: AgentEventsParts;

  constructor(its: AgentEventsParts) {
    this.#its = its;
  }

  // Never throws.
  hear(event: AgentEvent): void {
    try {
      this.#deal(event);
    } catch (error) {
      // No later try can mend what the log refuses. What was written before it stands.
      if (this.#its.current.turn && error instanceof EntryRefusedError) {
        this.#its.parts.trouble(error);
        this.#its.alsoWait(this.#its.cut('failed', error.message));
      } else {
        this.#its.giveUp(error);
      }
    }
  }

  #deal(event: AgentEvent): void {
    switch (event.kind) {
      case 'permission-asked':
        // It is started so that it never asks. If it does, no answer would leave it waiting.
        this.#its.process.session?.answer(event.id, { allow: false, reason: noPermission });
        return;
      case 'turn-opened':
        // What came since the last one ended goes into it, unless it is to be stopped.
        this.#its.alsoWait(
          this.#its.current.opened(event.by) ? this.#its.halt() : this.#its.steer(),
        );
        return;
      case 'turn-ended':
        this.#turnEnded(event);
        return;
      case 'message':
        this.#its.current.told(event);
        // Between turns it may have been the last that the agent held.
        if (event.state !== 'waiting' && !this.#its.current.isBusy) this.#its.next();
        return;
      case 'compacted':
        // Whoever asked for it writes what came of it.
        if (!this.#its.compacting.isUnderWay) this.#its.compacting.heard(event.before, event.after);
        this.#its.choice.mayFit();
        this.#its.next();
        return;
      case 'exited':
        this.#exited(event.reason);
        return;
      case 'tool-started':
        this.#its.current.heard.hear(event);
        this.#its.alsoWait(this.#its.warn());
        return;
      case 'text-part':
      case 'text':
      case 'tool-ended':
      case 'background':
      case 'published':
      case 'answering':
      case 'account-used':
        this.#its.current.heard.hear(event);
        break;
      case 'model':
    }
  }

  #turnEnded(event: Extract<AgentEvent, { kind: 'turn-ended' }>): void {
    this.#its.current.ended(event);
    this.#its.process.turnEnded();
    this.#its.choice.mayFit();
    this.#its.compacting.noteSize();
    this.#its.next();
  }

  // The process is gone and nobody asked for it.
  #exited(reason: string): void {
    const { isBusy, isStopping } = this.#its.current;
    // Also in a turn that it had opened by itself meanwhile.
    this.#its.compacting.lost();
    if (!isBusy) {
      this.#its.current.noBackground(true);
      return;
    }
    const text = isStopping ? 'The agent did not stop, so all it had started was ended.' : reason;
    this.#its.alsoWait(this.#its.cut(isStopping ? 'stopped' : 'cut', text));
  }
}
