import { fluxItem, type QueueItem } from '@flux/protocol';

import type { AgentFeatures } from '../agent/agent.ts';
import type { AgentProcess } from './agent-process.ts';
import type { CurrentTurn } from './current-turn.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { updateWarning } from './update-warning.ts';
import { WaitingMessages } from './waiting-messages.ts';
import { whoSpeaks } from './who-speaks.ts';

export interface SteeringParts {
  readonly parts: SessionParts;
  readonly log: SessionLog;
  readonly current: CurrentTurn;
  readonly process: AgentProcess;
  readonly features: AgentFeatures;
  // Closes the turn that runs, as its agent does not do what it should.
  readonly fail: (text: string) => Promise<void>;
}

const textOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

// Hands the steers that wait to the agent while its turn runs, in their order, and it reads them as
// soon as a tool of it ends (4-session-life, 3.3). Between turns none is given: a message that comes
// then starts a turn, or waits for the one that the agent is about to open.
export class Steering {
  // All that waits, and not only steers.
  readonly waiting: WaitingMessages;
  readonly #parts: SteeringParts;
  // Of the last update that the agent was warned of: when it was to cut.
  #warnedOf: number | undefined;

  constructor(parts: SteeringParts) {
    this.#parts = parts;
    this.waiting = new WaitingMessages(parts.parts, parts.log, parts.features.pictures);
  }

  // Nothing if all goes well. What it gives back never rejects.
  give(): Promise<void> | undefined {
    // After a sleep, the look that comes in a moment calls it again.
    if (this.#parts.parts.waking() || !this.#mayGive()) return undefined;
    for (const item of this.#due()) {
      const came = this.#hand(item);
      if (came !== 'given') return came === 'not given' ? undefined : came;
    }
    return this.warn();
  }

  // Tells the agent of an update that is about to cut its turn, once for each. Only while a tool of its own
  // runs: then it reads that in this turn, and else mostly in one more, which the update would have to wait
  // for. So whoever calls this at each look calls it when a tool begins, too. Gives back what `give` does.
  warn(): Promise<void> | undefined {
    const { parts, current } = this.#parts;
    const cutsAt = parts.cutsAt();
    if (cutsAt === undefined || cutsAt === this.#warnedOf || current.turn?.isInTool !== true) {
      return undefined;
    }
    if (parts.waking() || !this.#mayGive()) return undefined;
    const came = this.#hand(updateWarning(parts.newId(), cutsAt));
    if (came === 'not given') return undefined;
    this.#warnedOf = cutsAt;
    return came === 'given' ? undefined : came;
  }

  // `not given`: it could not be written, or its files are not here. It still waits if it did, and so does all
  // behind it. Else a promise if the agent did not take it, until its turn is closed.
  #hand(item: QueueItem): 'given' | 'not given' | Promise<void> {
    const { parts, log, current, process, fail } = this.#parts;
    const { session } = process;
    if (!session) return 'not given';
    const { id, from, sentTo, message = { text: '' } } = item;
    try {
      const files = message && this.waiting.take(message);
      if (!files || !current.steer(item, files.note)) return 'not given';
    } catch (error) {
      parts.trouble(error);
      return 'not given';
    }
    try {
      const { text, pictures } = this.waiting.given(message);
      const line = whoSpeaks.lineFor(parts.log, log.session, { from, sentTo, text });
      const answer = session.send({ id, text: whoSpeaks.withLine(line, text), pictures });
      current.sent(id);
      if (answer !== 'given') return fail(`The agent did not take the message: ${answer}`);
    } catch (error) {
      return fail(textOf(error));
    }
    return 'given';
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
    const steers = this.waiting.due().filter(({ mode }) => mode === 'steer');
    const end = steers.findIndex(
      (one) => fluxItem.isOfItsWork(one) || this.#parts.process.hasDropped(one.id),
    );
    return end === -1 ? steers : steers.slice(0, end);
  }
}
