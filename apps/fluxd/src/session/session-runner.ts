import type { QueueItem } from '@flux/protocol';

import type { AgentEvent, AgentSession, TurnEnded } from '../agent/agent.ts';
import { EntryRefusedError } from '../log/entry-refused-error.ts';
import { AgentProcess } from './agent-process.ts';
import { lacksFeature } from './lacks-feature.ts';
import { type SessionLog, sessionLog } from './session-log.ts';
import type { AgentHere, SessionParts } from './session-parts.ts';
import { Turn } from './turn.ts';
import { type GivenMessage, turnEntries } from './turn-entries.ts';
import { writeEntries } from './write-entries.ts';

const textOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

// Runs one session: each step is written down, then done, then its result is written
// (4-session-life, 3.2). Every write and every event is dealt with in one go, so no two steps of
// a session mix. Sessions know nothing of each other.
export class SessionRunner {
  readonly #parts: SessionParts;
  readonly #log: SessionLog;
  readonly #process: AgentProcess;
  // From before the entry that opens it is written, until after the one that closes it.
  #turn: Turn | undefined;
  // Given, and no end of a turn has named them yet.
  readonly #given = new Map<string, GivenMessage>();
  // The last turn was cut before its message was read, and that message is tried once more.
  #isSecondTry = false;
  // What waited when something of the turn could not be written. Set until that turn is closed.
  #broken: QueueItem[] | undefined;
  // It writes no more, as fluxd is ending.
  #isOver = false;
  // The latest step that waits for the agent. It never rejects.
  #step: Promise<void> = Promise.resolve();

  constructor(parts: SessionParts, here: AgentHere, session: string) {
    this.#parts = parts;
    this.#log = sessionLog(parts, session);
    this.#process = new AgentProcess(parts, here, this.#log, (event) => {
      this.#hear(event);
    });
  }

  // Starts the next turn, if one is due and none runs.
  next(): void {
    if (this.#broken) this.#mend(this.#broken);
    if (this.#log.isDeleted()) this.#hold();
    // A message the agent still holds opens a turn by itself.
    if (this.#turn || this.#given.size > 0) return;
    if (this.#log.isOurs()) this.#log.renewTerm();
    const [item] = this.#log.waiting();
    if (item !== undefined && this.#mayStart()) this.#begin(item);
  }

  // Ends the agent. A turn that runs stays open in the log, as after a crash.
  async close(): Promise<void> {
    this.#isOver = true;
    await Promise.all([this.#process.letGo()?.end(), this.#step]);
  }

  #mayStart(): boolean {
    const state = this.#log.state();
    // Anything else in `doing` was left by a fluxd that is gone, and has to be put right first.
    return (
      state?.doing === 'none' &&
      state.run !== 'waiting_for_account' &&
      this.#log.isOurs() &&
      !this.#log.isDeleted() &&
      !lacksFeature(this.#parts)
    );
  }

  // Bringing a deleted session back does not start it (1-log, 3.7).
  #hold(): void {
    if (!this.#log.isOurs() || this.#log.waiting().length === 0) return;
    try {
      this.#write(turnEntries.hold(this.#log));
    } catch (error) {
      this.#parts.trouble(error);
    }
  }

  // The turn that could not be written is closed as after a crash, as soon as a write works again
  // (1-log, 3.5). If it still does not, the next look tries once more.
  #mend(waited: QueueItem[]): void {
    this.#broken = undefined;
    if (!this.#turn) return;
    const text = 'Something of this turn could not be stored, so the agent was ended.';
    this.#alsoWait(this.#cut(this.#turn, 'cut', text, waited));
  }

  #begin(item: QueueItem): void {
    const { message } = item;
    if (!message) return;
    const given: GivenMessage = { item, message, sent: false, saidRead: false };
    this.#process.expectHistory();
    const turn = this.#newTurn('message');
    try {
      this.#write(turnEntries.begin(this.#log, turn, given, !this.#process.isRunning));
    } catch (error) {
      // Not written, so not given. It still waits in the queue.
      this.#turn = undefined;
      this.#parts.trouble(error);
      return;
    }
    this.#given.set(item.id, given);
    this.#step = this.#give(turn, given);
  }

  async #give(turn: Turn, given: GivenMessage): Promise<void> {
    try {
      const session = this.#process.session ?? (await this.#start());
      if (session === undefined) return;
      const answer = session.send({ id: given.item.id, text: given.message.text });
      given.sent = true;
      if (answer === 'given') return;
      await this.#cut(turn, 'failed', `The agent did not take the message: ${answer}`);
    } catch (error) {
      await this.#cut(turn, 'failed', textOf(error));
    }
  }

  // Nothing if this runner was closed meanwhile.
  async #start(): Promise<AgentSession | undefined> {
    const started = await this.#process.start();
    if (started?.isLost === true) this.#write(turnEntries.lostHistory(this.#log));
    return started?.session;
  }

  #hear(event: AgentEvent): void {
    try {
      this.#deal(event);
    } catch (error) {
      // No later try can mend what the log refuses. What was written before it stands.
      if (this.#turn && error instanceof EntryRefusedError) {
        this.#parts.trouble(error);
        this.#alsoWait(this.#cut(this.#turn, 'failed', error.message));
      } else {
        this.#giveUp(error);
      }
    }
  }

  #deal(event: AgentEvent): void {
    switch (event.kind) {
      // It is started so that it never asks for permission.
      case 'permission-asked':
      case 'model':
        return;
      case 'turn-opened':
        // The one that was begun for a message, or one more: the agent's own, or one for a message
        // that came too late for the turn it was given in.
        if (!this.#turn) this.#write([turnEntries.working(this.#log, this.#newTurn(event.by))]);
        return;
      case 'text-part':
        this.#turn?.stream(event.text);
        return;
      case 'text':
        // A subagent talks to the agent and not to the person.
        if (event.within === undefined) this.#say(event.text);
        return;
      case 'tool-started':
      case 'tool-ended':
        this.#turn?.tool(event);
        return;
      case 'turn-ended':
        this.#ended(event);
        return;
      case 'message':
        this.#told(event);
        return;
      case 'background':
        this.#write([turnEntries.background(this.#log, event.work)]);
        return;
      case 'compacted':
        this.#write([this.#log.change({ context: event.after, contextCompacted: event.after })]);
        return;
      case 'exited':
        this.#exited(event.reason);
    }
  }

  #say(text: string): void {
    const turn = this.#turn;
    if (!turn || text === '') return;
    this.#write(turnEntries.say(this.#log, turn, text));
    turn.finishPiece(text);
  }

  #ended(event: TurnEnded): void {
    const turn = this.#turn;
    if (!turn) return;
    const read = event.answered.filter((id) => this.#given.has(id));
    this.#write(turnEntries.end(this.#log, turn, event, read));
    this.#process.turnEnded();
    this.#isSecondTry = false;
    for (const id of read) this.#given.delete(id);
    this.#close(turn);
    void this.#noteSize();
    this.next();
  }

  #told({ id, state }: Extract<AgentEvent, { kind: 'message' }>): void {
    const given = this.#given.get(id);
    if (given && state === 'read') given.saidRead = true;
    // Unread, and the agent will not come back to it.
    if (!given || state !== 'dropped') return;
    this.#write([turnEntries.takeBack(this.#log, given, 'held')]);
    this.#given.delete(id);
  }

  // The process is gone and nobody asked for it.
  #exited(reason: string): void {
    if (this.#turn || this.#given.size > 0) {
      this.#step = this.#cut(this.#turn ?? this.#newTurn('message'), 'cut', reason);
    } else if (this.#log.state()?.background) {
      this.#write([turnEntries.background(this.#log, [])]);
    }
  }

  // Closes a turn that the agent does not close itself. What it has read only its history can
  // tell, and only once the process is gone.
  async #cut(
    turn: Turn,
    how: 'cut' | 'failed',
    text: string,
    before = this.#log.waiting(),
  ): Promise<void> {
    try {
      await this.#process.letGo()?.end();
      const history = await this.#process.history();
      if (this.#isClosed()) return;
      const given = [...this.#given.values()];
      // A message that was not read is given again, but once, or a crash at every start would go on
      // for ever. Work that was cut is the person's to look at, until Flux can say "carry on".
      const isUntouched = turnEntries.isUntouched(turn, { given, history });
      const mayTryAgain = how === 'cut' && isUntouched && !this.#isSecondTry;
      // Whoever wrote meanwhile wants it to go on.
      const hold =
        !mayTryAgain && this.#log.waiting().every(({ id }) => before.some((one) => one.id === id));
      this.#write(turnEntries.cut(this.#log, turn, { how, text, given, history, hold }));
      this.#isSecondTry = mayTryAgain;
      this.#given.clear();
      this.#close(turn);
      this.next();
    } catch (error) {
      // What waited before the first try to write this still counts.
      this.#broken = before;
      this.#giveUp(error);
    }
  }

  // Not waited for: an agent that does not answer must not hold up the next turn.
  async #noteSize(): Promise<void> {
    const size = await this.#process.contextSize();
    if (size === undefined || size === this.#log.state()?.context) return;
    try {
      this.#write([this.#log.change({ context: size })]);
    } catch (error) {
      this.#giveUp(error);
    }
  }

  // What the agent did could not be written, so it is ended (1-log, 3.5). A turn that ran stays
  // open, here as in the log, until a later look can close it. Between turns nothing is lost.
  #giveUp(error: unknown): void {
    this.#turn?.over();
    if (this.#turn) this.#broken ??= this.#log.waiting();
    this.#alsoWait(this.#process.letGo()?.end());
    this.#parts.trouble(error);
  }

  #alsoWait(other: Promise<void> | undefined): void {
    const before = this.#step;
    this.#step = (async (): Promise<void> => {
      await Promise.all([before, other]);
    })();
  }

  // As a call, since it can change during any wait.
  #isClosed(): boolean {
    return this.#isOver;
  }

  #newTurn(openedBy: Turn['openedBy']): Turn {
    const { newId, live } = this.#parts;
    const turn = new Turn(this.#log.session, { id: newId(), openedBy }, live);
    this.#turn = turn;
    return turn;
  }

  #close(turn: Turn): void {
    turn.over();
    this.#turn = undefined;
  }

  #write(drafts: Parameters<typeof writeEntries>[1]): void {
    writeEntries(this.#parts, drafts);
  }
}
