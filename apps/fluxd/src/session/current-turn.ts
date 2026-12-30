import type { LatestTurn, QueueItem, SessionState } from '@flux/protocol';
import { fluxItem } from '@flux/protocol';

import type {
  AgentEvent,
  AgentHistory,
  AgentSession,
  AgreedSignIn,
  BackgroundWork,
  TurnEnded,
} from '../agent/agent.ts';
import { LeftRunning } from './left-running.ts';
import { publishedEntry } from './published-entry.ts';
import type { Away, CameBack, SessionLog } from './session-log.ts';
import type { AgentHere, SessionParts } from './session-parts.ts';
import { type Looked, type MayGo, type Running, SignInGate } from './sign-in-gate.ts';
import { Turn } from './turn.ts';
import { type Cut, type GivenMessage, type ToKnow, turnEntries } from './turn-entries.ts';
import { writeEntries } from './write-entries.ts';

type Draft = Parameters<typeof writeEntries>[1][number];

// What the agent only tells of, and nothing is done about.
type Told = Extract<
  AgentEvent,
  | { kind: 'text-part' | 'text' | 'tool-started' | 'tool-ended' }
  | { kind: 'background' | 'published' | 'answering' }
>;

export interface Beginning extends Pick<MayGo, 'payer' | 'entries'> {
  readonly item: QueueItem;
  // No process of the agent runs yet that could take it.
  readonly isStart: boolean;
  // For the person, about the files of the message.
  readonly note?: string | undefined;
  // The orders that go in front of it.
  readonly toKnow?: readonly ToKnow[];
}

interface Left {
  // Nothing if none ran.
  readonly turn: Pick<LatestTurn, 'id' | 'openedBy'> | undefined;
  // The last it wrote.
  readonly said: string;
  readonly given: readonly GivenMessage[];
}

interface Cutting {
  // For the person.
  readonly text?: string;
  readonly history: AgentHistory | undefined;
  // What waited when it went wrong.
  readonly waited: readonly QueueItem[];
  // Nothing needs to wait for the person.
  readonly goOn: boolean;
  // The box was away, and the person is asked first.
  readonly away?: Away | undefined;
}

// So many turns in a row that may cost money are lost to the service before the person is asked.
const mostPaid = 3;
// After so long without the service the person hears of it, and Flux goes on trying.
const longOut = 2 * 60 * 60_000;
const stoppedTrying = `The service failed ${String(mostPaid)} turns in a row, and each may have cost money. So Flux does not try again by itself.`;

// The turn of a session that runs, if one does, and the messages the agent was given and has not
// answered. Every change is written to the log first, and counts only once it is.
export class CurrentTurn {
  readonly #parts: SessionParts;
  readonly #leftRunning: LeftRunning;
  readonly #log: SessionLog;
  // Before each of its turns.
  readonly gate: SignInGate;
  // From before the entry that opens it is written, until after the one that closes it.
  #turn: Turn | undefined;
  #last: Turn | undefined;
  // Given, and no end of a turn has named them yet.
  readonly #given = new Map<string, GivenMessage>();
  #payer: MayGo['payer'] = {};
  // Being stopped, by this command if it was one.
  // `before`: what the session comes to again, if nobody asked for the Stop.
  #stopping: { readonly command?: string; readonly before?: Partial<SessionState> } | undefined;
  // Stopped, and no message since. What the agent opens by itself is stopped as well.
  #isHeld = false;
  // The last turn was cut before its message was read, and that message is tried once more.
  #isSecondTry = false;
  // Turns in a row that may have cost money and that the service ended.
  #paidTries = 0;
  // Since when every turn was lost to the service. Counted anew after a restart of fluxd, as the
  // tries are.
  #outSince: number | undefined;
  // It needs somebody for as long as the service does not answer.
  #isStuck = false;

  constructor(parts: SessionParts, here: AgentHere, log: SessionLog) {
    this.#parts = parts;
    this.#log = log;
    this.gate = new SignInGate(parts, here, log);
    this.#leftRunning = new LeftRunning(log);
  }

  get turn(): Turn | undefined {
    return this.#turn;
  }

  // Whether an agent that was started with this may open turns by itself.
  mayGoOn(agreed: AgreedSignIn): boolean {
    return this.gate.isStillAgreed(this.#running(agreed));
  }

  // Whether the next turn may start with what was found. `running`: what an agent that runs was
  // started with.
  judge(looked: Looked, running: AgreedSignIn | undefined): ReturnType<SignInGate['judge']> {
    return this.gate.judge(looked, running && this.#running(running));
  }

  // A message the agent still holds opens a turn by itself.
  get isBusy(): boolean {
    return this.#turn !== undefined || this.#given.size > 0;
  }

  get holdsMessages(): boolean {
    return this.#given.size > 0;
  }

  // What waits did so only for a time, and that is over by now.
  get isTimeUp(): boolean {
    return !this.isBusy && this.gate.isTimeUp && this.#log.waiting().length > 0;
  }

  // A turn runs and goes on, and the agent has all that it was given so far.
  get takesSteers(): boolean {
    const given = [...this.#given.values()];
    return this.#turn !== undefined && !this.isStopping && given.every(({ sent }) => sent);
  }

  get isStopping(): boolean {
    return this.#stopping !== undefined;
  }

  // What a fluxd that is gone left open, to be cut. Gives back whether that is anything.
  takeUp({ turn, said, given }: Left): boolean {
    if (turn) {
      this.#turn = new Turn(this.#log.session, turn, this.#parts);
      this.#turn.takeUp(said);
    }
    for (const one of given) this.#given.set(one.item.id, one);
    if (this.#log.state()?.doing === 'stop') this.stop();
    return this.isBusy;
  }

  // Nothing for a message that has no text here.
  begin({ item, payer, entries, isStart, note, toKnow = [] }: Beginning): GivenMessage | undefined {
    const { message } = item;
    if (!message) return undefined;
    const given: GivenMessage = { item, message, toKnow, sent: false, saidRead: false };
    const turn = this.#open(fluxItem.isOfItsWork(item) ? 'carry_on' : 'message');
    const isStuck = this.#mayStillBeStuck;
    try {
      const begun = turnEntries.begin(this.#log, turn, given, { isStart, isStuck });
      this.write([...entries, ...begun, ...this.#say(note)]);
    } catch (error) {
      // Not written, so not given. It still waits in the queue.
      this.#turn = undefined;
      throw error;
    }
    this.#given.set(item.id, given);
    this.#isStuck = isStuck;
    this.#payer = payer;
    // Once it is over, a "carry on" is there only because the person wants it.
    if (item.from !== 'flux' || this.gate.isTryingOver) {
      this.#paidTries = 0;
      this.gate.isTryingOver = false;
    }
    this.#isHeld = false;
    return given;
  }

  // One more message for the turn that runs. Gives back whether there is one, and it has a text here.
  steer(item: QueueItem, note?: string): boolean {
    const turn = this.#turn;
    const { message } = item;
    if (!turn || !message) return false;
    const given: GivenMessage = { item, message, sent: false, saidRead: false };
    this.write([...turnEntries.give(this.#log, turn, given), ...this.#say(note)]);
    this.#given.set(item.id, given);
    return true;
  }

  // Only the agent can say from now on what became of it.
  sent(message: string): void {
    const given = this.#given.get(message);
    if (given) given.sent = true;
  }

  // The agent opened one: that which was begun for a message, or one more, which is its own or for
  // a message that came too late for the turn it was given in. Gives back whether to stop it.
  opened(by: Turn['openedBy']): boolean {
    if (this.#turn) return false;
    const turn = this.#open(by);
    const { run, why = null } = this.#log.state() ?? {};
    const isStuck = this.#mayStillBeStuck;
    this.write([turnEntries.working(this.#log, turn, {}, isStuck)]);
    this.#isStuck = isStuck;
    if (by === 'agent') this.#leftRunning.opened(turn);
    // Nothing is done any more in the folder that the agent is to leave.
    if (!this.#isHeld && !this.#log.needsWorktree()) return false;
    // A question to the person, say, is still one.
    this.#stopping = this.#isHeld || run === undefined ? {} : { before: { run, why } };
    return true;
  }

  say(text: string): void {
    const turn = this.#turn;
    if (!turn || text === '') return;
    this.write(turnEntries.say(this.#log, turn, text));
    turn.finishPiece(text);
  }

  // Written at once if it is another than before, and else with the end of the turn.
  answering(model: string): void {
    const turn = this.#turn;
    if (!turn) return;
    turn.model = model;
    this.#outSince = undefined;
    if (this.#isStuck) this.write([turnEntries.works(this.#log)]);
    this.#isStuck = false;
    if (this.#log.state()?.answered?.model === model) return;
    this.write([this.#log.change({ answered: { turn: turn.id, model } })]);
  }

  // Writes that it is being stopped, and holds the queue at once.
  stopEntries(): Draft[] {
    return turnEntries.stopping(this.#log);
  }

  // Once that is written.
  stop(command?: string): void {
    this.#stopping = command === undefined ? {} : { command };
    this.#isHeld = true;
  }

  // The turn is about to end by itself. Gives back what the agent is to do first, if anything.
  atEnd(): string | undefined {
    return this.#turn?.atEnd([...this.#given.values()].some(({ saidRead }) => !saidRead));
  }

  ended(event: TurnEnded): void {
    const turn = this.#turn;
    if (!turn) return;
    const read = event.answered.filter((id) => this.#given.has(id));
    const { state, entries } = this.gate.ended(event, this.#payer);
    const account = this.#payer.account ?? null;
    const isOut = event.how === 'out' && event.why === 'service';
    const tries = isOut && this.gate.mayCost(this.#payer) ? this.#paidTries + 1 : 0;
    const { attachments } = this.#parts;
    const waiting = this.#log.queue().filter((one) => attachments.hasAll(one.message?.attachments));
    const isEnough = tries >= mostPaid && waiting.length === 0;
    const outSince = isOut ? (this.#outSince ?? this.#parts.now()) : undefined;
    const isLong = outSince !== undefined && this.#parts.now() - outSince >= longOut;
    // A message that the agent still holds opens a turn by itself.
    const mayCarryOn = !this.isStopping && !isEnough && read.length === this.#given.size;
    const end = {
      read: turnEntries.idsOf(read.flatMap((id) => this.#given.get(id) ?? [])),
      waiting,
      account,
      report: this.#parts.newId(),
      isStopping: this.isStopping,
      goesOn: !isEnough && read.length < this.#given.size,
      state: state ?? this.#stopping?.before ?? turn.before,
      ...((isEnough || isLong || (isOut && this.#isStuck)) && {
        state: { run: 'needs_you' } as const,
      }),
      ...(mayCarryOn && { carryOn: this.#parts.newId() }),
    };
    // The agent does not say it again, so it has to outlast a write that fails.
    this.#leftRunning.usage.add(account, event.usage);
    this.#leftRunning.usage.take(account, (usage) => {
      this.write([
        ...entries,
        ...turnEntries.end(this.#log, turn, { ...event, usage }, end),
        ...(isEnough ? [turnEntries.note(this.#log, stoppedTrying)] : []),
        ...this.#stopResult(),
      ]);
    });
    for (const id of read) this.#given.delete(id);
    this.#isSecondTry = false;
    this.#paidTries = tries;
    this.#outSince = outSince;
    this.#isStuck = false;
    this.gate.isTryingOver ||= isEnough;
    this.#close(turn);
  }

  told({ id, state }: Extract<AgentEvent, { kind: 'message' }>): void {
    const given = this.#given.get(id);
    if (given && state === 'read') {
      given.saidRead = true;
      this.#turn?.messageRead();
      if (this.#turn) return;
      // It says so late, after the end of the turn that did not name it, and opens none for it.
      this.#open('message').closes(this.#last, this.#log.state());
      this.ended({ kind: 'turn-ended', how: 'finished', answered: [id], usage: [] });
      return;
    }
    // Unread, and the agent will not come back to it.
    if (!given || state !== 'dropped') return;
    // Whoever wrote after a Stop wants it to go on.
    const isFree = this.isStopping && this.#log.waiting().length > 0;
    this.write(
      isFree
        ? turnEntries.takeBack(this.#log, given, 'waiting')
        : turnEntries.stopped(this.#log, given),
    );
    this.#given.delete(id);
  }

  // Whether the agent surely read nothing of what it was given, so that all of it waits again once
  // the turn is closed.
  isUnread(history: AgentHistory | undefined): boolean {
    const given = [...this.#given.values()];
    const turn = this.#turn;
    return turn !== undefined && turnEntries.cameOf(turn, { given, history }) === 'nothing';
  }

  // The agent runs, and this account pays until it ends.
  startedFor(account: string | undefined): void {
    this.#leftRunning.usage.startedFor(account);
  }

  // Its agent is about to be ended. Only in the middle of a turn: one that is idle is ended at once, as
  // it could begin a turn meanwhile. It also is while the turn that begins is for the next agent. As
  // fluxd ends, the turn stays open, and the next fluxd closes it.
  leaving(agent: AgentSession, isOver: boolean): Promise<void> | undefined {
    const isAtWork =
      this.#turn?.openedBy === 'agent' || [...this.#given.values()].some(({ sent }) => sent);
    return this.#turn && isAtWork && !isOver ? this.#leftRunning.usage.readFrom(agent) : undefined;
  }

  // What that cost is in no turn, and would be lost with the process. The next turn has it.
  async compacted(agent: AgentSession): Promise<void> {
    await this.#leftRunning.usage.keep(agent);
  }

  // Closes a turn that the agent does not close itself, once its process is gone.
  cut(how: Cut['how'], { text, history, waited, goOn, away }: Cutting): void {
    const turn = this.#turn ?? this.#open('message');
    const given = [...this.#given.values()];
    const account = this.#payer.account ?? null;
    // A message that was not read is given again, but once, or a crash at every start would go on
    // for ever. Work that was cut goes on once Flux says "carry on". If that is cut as well, the
    // person has to look. If the box was away, that person has to say so in any case.
    const cameOf = turnEntries.cameOf(turn, { given, history });
    const mayTryAgain = !away && how === 'cut' && cameOf === 'nothing' && !this.#isSecondTry;
    const isEnough = !away && turn.openedBy === 'carry_on';
    const mayCarryOn = how === 'cut' && cameOf === 'some' && !isEnough;
    const carryOn = mayCarryOn ? this.#parts.newId() : undefined;
    // Whoever wrote meanwhile wants it to go on, but may not know that a message was perhaps not
    // read. After a Stop that person did.
    const isNew = ({ id }: QueueItem): boolean => waited.every((one) => one.id !== id);
    const hasNew =
      !(how !== 'stopped' && cameOf === 'unsure') &&
      this.#log.waiting().some((item) => isNew(item));
    const goesOn = mayTryAgain || (mayCarryOn && !away);
    const hold = !goOn && !goesOn && !hasNew;
    const ending = { how, text, given, history, hold, account, carryOn, away };
    this.#leftRunning.usage.takeCut(account, (usage) => {
      this.write([
        ...turnEntries.cut(this.#log, turn, { ...ending, usage }),
        ...this.#stopResult(),
      ]);
    });
    this.#isSecondTry = mayTryAgain;
    // This one is ours and not the person's, so it does not start the count again.
    if (mayCarryOn) this.gate.isTryingOver = false;
    this.#given.clear();
    this.#close(turn);
  }

  // What is only written down or shown, and changes nothing about what is done next.
  hear(event: Told): void {
    switch (event.kind) {
      case 'text-part':
        this.#turn?.stream(event.text);
        return;
      case 'text':
        // A subagent talks to the agent and not to the person.
        if (event.within === undefined) this.say(event.text);
        return;
      case 'tool-started':
        this.#turn?.tool(event);
        return;
      case 'tool-ended':
        this.#toolEnded(event);
        return;
      case 'background':
        this.background(event.work);
        return;
      case 'published':
        this.published(event);
        return;
      case 'answering':
        this.answering(event.model);
    }
  }

  // Also without a turn, as a subagent in the background goes on after the one it began in.
  #toolEnded(event: Extract<AgentEvent, { kind: 'tool-ended' }>): void {
    const { id, output, failed } = event;
    this.#parts.details.ended({ session: this.#log.session, id, output, failed });
    this.#turn?.tool(event);
  }

  // What the agent has left running by now.
  background(work: readonly BackgroundWork[]): void {
    this.#leftRunning.changed(() => {
      this.write([this.#leftRunning.entry(work)]);
    });
  }

  published(event: Extract<AgentEvent, { kind: 'published' }>): void {
    const entry = publishedEntry(this.#log, event);
    if (entry) this.write([entry]);
  }

  // Its background work went with the process.
  noBackground(): void {
    if (!this.#log.state()?.background) return;
    this.write([...turnEntries.lost(this.#log), this.#leftRunning.entry([])]);
  }

  // No process runs, and the next one hears nothing of what this one left.
  processGone(): void {
    this.#leftRunning.gone();
  }

  // What waits, until somebody writes.
  hold(): void {
    const drafts = turnEntries.hold(this.#log);
    if (drafts.length > 0) this.write(drafts);
  }

  // Between turns, after the box was away. Nothing if there is nothing to go on with. `isDue`:
  // something else than a message is.
  askFirst(away: CameBack, isDue: boolean): void {
    const waiting = this.#log.waiting();
    const isOld = ({ id, from }: QueueItem): boolean =>
      from === 'flux' || away.waited.some((one) => one.id === id);
    if (waiting.length === 0 && !isDue) return;
    // Whoever wrote since wants it to go on, as after every hold.
    if (waiting.every((one) => isOld(one))) this.write(turnEntries.askFirst(this.#log, away));
  }

  // For the person.
  note(text: string): void {
    this.write([turnEntries.note(this.#log, text)]);
  }

  write(drafts: readonly Draft[]): void {
    writeEntries(this.#parts, drafts);
  }

  // It needs somebody as the service does not answer, and a turn that only begins says nothing else.
  get #mayStillBeStuck(): boolean {
    const { run, why } = this.#log.state() ?? {};
    return run === 'needs_you' && why === 'service' && !this.gate.isTryingOver;
  }

  #say(note: string | undefined): Draft[] {
    return note === undefined ? [] : [turnEntries.note(this.#log, note)];
  }

  #stopResult(): Draft[] {
    const id = this.#stopping?.command;
    return id === undefined
      ? []
      : [{ kind: 'command.result', body: { id, state: 'done', code: null } }];
  }

  #running(agreed: AgreedSignIn): Running {
    return { agreed, payer: this.#payer, hasWork: this.#leftRunning.matters };
  }

  #open(openedBy: Turn['openedBy']): Turn {
    this.#turn = new Turn(this.#log.session, { id: this.#parts.newId(), openedBy }, this.#parts);
    return this.#turn;
  }

  #close(turn: Turn): void {
    turn.over();
    this.#leftRunning.closed(turn);
    this.#last = turn;
    this.#turn = undefined;
    this.#stopping = undefined;
  }
}
