import type { AgentFeatures } from '../agent/agent.ts';
import type { AgentProcess } from './agent-process.ts';
import type { CurrentTurn } from './current-turn.ts';
import type { SessionLog } from './session-log.ts';

export interface SteeringParts {
  readonly log: SessionLog;
  readonly current: CurrentTurn;
  readonly process: AgentProcess;
  readonly features: AgentFeatures;
  // Closes the turn that runs, as its agent does not do what it should.
  readonly fail: (text: string) => Promise<void>;
  // Something could not be written, so it was not given either.
  readonly trouble: (error: unknown) => void;
}

const textOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

// Hands the steers that wait to the agent while its turn runs, in their order, and it reads them as
// soon as a tool of it ends (4-session-life, 3.3). Between turns none is given: a message that comes
// then starts a turn, or waits for the one that the agent is about to open.
export class Steering {
  readonly #parts: SteeringParts;

  constructor(parts: SteeringParts) {
    this.#parts = parts;
  }

  // Nothing if all goes well. What it gives back never rejects.
  give(): Promise<void> | undefined {
    const { current, process, fail, trouble } = this.#parts;
    const { session } = process;
    if (!session || !this.#mayGive()) return undefined;
    for (const item of this.#due()) {
      try {
        if (!current.steer(item)) return undefined;
      } catch (error) {
        // It still waits, and so does all behind it.
        trouble(error);
        return undefined;
      }
      const { id, message } = item;
      try {
        const answer = session.send({ id, text: message?.text ?? '' });
        current.sent(id);
        if (answer !== 'given') return fail(`The agent did not take the message: ${answer}`);
      } catch (error) {
        return fail(textOf(error));
      }
    }
    return undefined;
  }

  #mayGive(): boolean {
    const { log, current, process, features } = this.#parts;
    const { agreed } = process;
    return (
      features.steer &&
      current.takesSteers &&
      log.isOurs() &&
      // Otherwise it waits for a turn that is paid for as the person wants it by now.
      agreed !== undefined &&
      current.mayGoOn(agreed)
    );
  }

  // None gets before one that has to wait for a turn of its own: a "carry on", or one that this
  // process dropped at a Stop and takes no more.
  #due(): ReturnType<SessionLog['waiting']> {
    const steers = this.#parts.log.waiting().filter(({ mode }) => mode === 'steer');
    const end = steers.findIndex(
      ({ id, from }) => from === 'flux' || this.#parts.process.hasDropped(id),
    );
    return end === -1 ? steers : steers.slice(0, end);
  }
}
