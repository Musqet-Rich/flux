import type { QueueItem } from '@flux/protocol';

import type { AgentEvent, AgentHistory, AgentSession, TurnEnded } from '../agent/agent.ts';
import { lacksFeature } from './lacks-feature.ts';
import type { SessionLog } from './session-log.ts';
import { sessionLog } from './session-log.ts';
import { sessionNames } from './session-names.ts';
import type { AgentHere, SessionParts } from './session-parts.ts';
import { startAgent } from './start-agent.ts';
import { Turn } from './turn.ts';
import type { GivenMessage } from './turn-entries.ts';
import { turnEntries } from './turn-entries.ts';
import { writeEntries } from './write-entries.ts';

// One process of the agent. What an earlier one still says is known by this and left alone.
interface Run {
  process?: AgentSession;
}

const textOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

// Runs one session: each step is written down, then done, then its result is written
// (4-session-life, 3.2). Every write and every event is dealt with in one go, so no two steps of
// a session mix. Sessions know nothing of each other.
export class SessionRunner {
  readonly #parts: SessionParts;
  readonly #here: AgentHere;
  readonly #log: SessionLog;
  #run: Run | undefined;
  // From before the entry that opens it is written, until after the one that closes it.
  #turn: Turn | undefined;
  // Given, and no end of a turn has named them yet.
  readonly #given = new Map<string, GivenMessage>();
  // It writes no more, as fluxd is ending.
  #isOver = false;
  // The latest step that waits for the agent. It never rejects.
  #step: Promise<void> = Promise.resolve();

  constructor(parts: SessionParts, here: AgentHere, session: string) {
    this.#parts = parts;
    this.#here = here;
    this.#log = sessionLog(parts, session);
  }

  // Starts the next turn, if one is due and none runs.
  next(): void {
    // A message the agent still holds opens a turn by itself.
    if (this.#isOver || this.#turn || this.#given.size > 0) return;
    const item = this.#log.queue().find(({ status }) => status === 'waiting');
    if (item !== undefined && this.#mayStart()) this.#begin(item);
  }

  // Ends the agent. A turn that runs stays open in the log, as after a crash.
  async close(): Promise<void> {
    this.#isOver = true;
    await Promise.all([this.#letGo()?.end(), this.#step]);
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

  #begin(item: QueueItem): void {
    const { message } = item;
    if (!message) return;
    const given: GivenMessage = { item, message, sent: false };
    // Then its agent has to have a history by now.
    const hadTurn = this.#log.state()?.turn?.how === 'finished';
    const turn = this.#newTurn('message');
    try {
      this.#write(turnEntries.begin(this.#log, turn, given, this.#run === undefined));
    } catch (error) {
      // Not written, so not given. It still waits in the queue.
      this.#turn = undefined;
      this.#parts.trouble(error);
      return;
    }
    this.#given.set(item.id, given);
    this.#step = this.#give(turn, given, hadTurn);
  }

  async #give(turn: Turn, given: GivenMessage, hadTurn: boolean): Promise<void> {
    try {
      const process = this.#run?.process ?? (await this.#start(hadTurn));
      if (process === undefined) return;
      const answer = process.send({ id: given.item.id, text: given.message.text });
      given.sent = true;
      if (answer === 'given') return;
      await this.#cut(turn, 'failed', `The agent did not take the message: ${answer}`);
    } catch (error) {
      await this.#cut(turn, 'failed', textOf(error));
    }
  }

  // Nothing if this runner was closed meanwhile.
  async #start(hadTurn: boolean): Promise<AgentSession | undefined> {
    const run: Run = {};
    this.#run = run;
    const { process, isNew } = await startAgent(this.#parts, this.#here, this.#log, (event) => {
      if (this.#run === run) this.#hear(event);
    });
    if (this.#run !== run) {
      await process.end();
      return undefined;
    }
    run.process = process;
    if (isNew && hadTurn) {
      const text = 'The agent no longer has its history of this session, and starts without it.';
      this.#write([turnEntries.note(this.#log, text)]);
    }
    return process;
  }

  #hear(event: AgentEvent): void {
    try {
      this.#deal(event);
    } catch (error) {
      this.#giveUp(error);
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
        if (event.state === 'dropped') this.#dropped(event.id);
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
    for (const id of read) this.#given.delete(id);
    this.#close(turn);
    void this.#noteSize();
    this.next();
  }

  // Unread, and the agent will not come back to it.
  #dropped(id: string): void {
    const given = this.#given.get(id);
    if (!given) return;
    this.#write([turnEntries.takeBack(this.#log, given, 'held')]);
    this.#given.delete(id);
  }

  // The process is gone and nobody asked for it.
  #exited(reason: string): void {
    this.#run = undefined;
    if (this.#turn || this.#given.size > 0) {
      this.#step = this.#cut(this.#turn ?? this.#newTurn('message'), 'cut', reason);
    } else if (this.#log.state()?.background) {
      this.#write([turnEntries.background(this.#log, [])]);
    }
  }

  // Closes a turn that the agent does not close itself. What it has read only its history can
  // tell, and only once the process is gone.
  async #cut(turn: Turn, how: 'cut' | 'failed', text: string): Promise<void> {
    try {
      const before = this.#waiting();
      await this.#letGo()?.end();
      const history = await this.#history();
      if (this.#isClosed()) return;
      // Whoever wrote meanwhile wants it to go on.
      const hold = [...this.#waiting()].every((id) => before.has(id));
      const given = [...this.#given.values()];
      this.#write(turnEntries.cut(this.#log, turn, { how, text, given, history, hold }));
      this.#given.clear();
      this.#close(turn);
      this.next();
    } catch (error) {
      this.#giveUp(error);
    }
  }

  // One that cannot be looked at says nothing about any message.
  async #history(): Promise<AgentHistory> {
    const place = { ...this.#parts.signIn(), session: sessionNames.forAgent(this.#log.session) };
    try {
      return (await this.#here.agent.history(place)) ?? { read: new Set(), doubtful: false };
    } catch {
      return { read: new Set(), doubtful: true };
    }
  }

  // Not waited for: an agent that does not answer must not hold up the next turn.
  async #noteSize(): Promise<void> {
    const run = this.#run;
    // It may be gone, or not say. Then the last size known stands.
    const [answer] = await Promise.allSettled([run?.process?.contextSize()]);
    const size = answer.status === 'fulfilled' ? answer.value?.size : undefined;
    if (run !== this.#run || size === undefined || size === this.#log.state()?.context) return;
    try {
      this.#write([this.#log.change({ context: size })]);
    } catch (error) {
      this.#giveUp(error);
    }
  }

  // What the agent did could not be written, so it is ended (1-log, 3.5). A turn that ran
  // stays open, here as in the log, so nothing more is given. Between turns nothing is lost.
  #giveUp(error: unknown): void {
    this.#turn?.over();
    void this.#letGo()?.end();
    this.#parts.trouble(error);
  }

  #waiting(): Set<string> {
    const waiting = this.#log.queue().filter(({ status }) => status === 'waiting');
    return new Set(waiting.map(({ id }) => id));
  }

  // As a call, since it can change during any wait.
  #isClosed(): boolean {
    return this.#isOver;
  }

  // From here on, nothing the process says counts.
  #letGo(): AgentSession | undefined {
    const process = this.#run?.process;
    this.#run = undefined;
    return process;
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
