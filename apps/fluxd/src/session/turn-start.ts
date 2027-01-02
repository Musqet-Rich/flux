import { SignInChangedError } from '../agent/sign-in-changed-error.ts';
import type { StartedProcess } from './agent-process.ts';
import type { CompactStep } from './compact-step.ts';
import { lacksFeature } from './lacks-feature.ts';
import { messageOf } from './message-of.ts';
import { type Judged, type Looked, type MayGo, type MustWait, SignInGate } from './sign-in-gate.ts';
import { Steering, type SteeringParts } from './steering.ts';
import { type GivenMessage, turnEntries } from './turn-entries.ts';
import { type Dues, WakeStep } from './wake-step.ts';
import { whyItWaits } from './why-it-waits.ts';

export type { Dues };

export interface TurnStartParts extends SteeringParts, Dues {
  readonly compacting: CompactStep;
  // Whether nothing may be written any more.
  readonly isOver: () => boolean;
  // Whether something could not be written, and has to be put right first.
  readonly isBroken: () => boolean;
  // Ends the agent if it was started with something that is taken back by now. Gives back whether it
  // did, and then the session looks again once it is gone.
  readonly dropUnagreed: () => boolean;
  // Ends the agent. The session looks again once it is gone.
  readonly end: () => void;
  readonly started: (started: StartedProcess) => void;
  // Puts the agent on the model and effort that are chosen by now. Nothing if it has them.
  readonly settle: () => Promise<void> | undefined;
  // Closes the turn that was begun, as the agent will not. `goOn`: the message may be tried again.
  readonly fail: (text: string, goOn?: boolean) => Promise<void>;
  readonly stopped: () => Promise<void>;
}

type Session = StartedProcess['session'];

const textOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

// Takes a session from a message that waits to one the agent has: who pays, then the entries, then
// a process that signs in as agreed, then the message.
export class TurnStart {
  readonly #parts: TurnStartParts;
  readonly #steering: Steering;
  readonly #wake: WakeStep;
  #isLooking = false;
  // What was asked for when something else had to be put right first, or during a look.
  #isAsked = false;
  // The last start found another sign-in than the look just before it.
  #hasChanged = false;

  constructor(parts: TurnStartParts) {
    this.#parts = parts;
    const { log, current, process, features, fail } = parts;
    this.#wake = new WakeStep(log, parts.wakes, parts.parts.newId);
    this.#steering = new Steering({ parts: parts.parts, log, current, process, features, fail });
  }

  // Hands over what need not wait for a turn of its own. Never rejects.
  steer(): Promise<void> | undefined {
    return this.#parts.isBroken() ? undefined : this.#steering.give();
  }

  // A tool of the agent began, so it can be told of an update that waits. Never rejects. Nothing is broken
  // then, as its agent is ended with that and is not heard any more.
  warn(): Promise<void> | undefined {
    return this.#steering.warn();
  }

  // What the person is to know of what waits.
  word(): string | undefined {
    return this.#steering.waiting.word();
  }

  // Nothing if no turn is due. What it gives back never rejects.
  next(again: boolean): Promise<void> | undefined {
    const isAsked = again || this.#isAsked;
    // The look that is under way began before, so it may not see what this one is asked for.
    if (this.#parts.isBroken() || this.#isLooking) {
      this.#isAsked = isAsked;
      return undefined;
    }
    if (!this.#isDue() || !this.#mayLook(isAsked)) return undefined;
    this.#isAsked = false;
    return this.#look(isAsked);
  }

  // Also if the context is only to be compacted, but not before the person let the session go on after
  // a long time away.
  #isDue(): boolean {
    if (this.#due() !== undefined) return true;
    const { compacting, log } = this.#parts;
    return this.#isReady() && compacting.isAsked && log.state()?.why !== 'away';
  }

  #mayLook(isAsked: boolean): boolean {
    const { current, log, row } = this.#parts;
    if (!current.gate.isDue(isAsked)) return false;
    const isHeld = row.isHeld(log.session) && this.#due() !== undefined && !this.#isAwaited();
    this.#isAsked ||= isHeld && isAsked;
    return !isHeld;
  }

  // The operator does not wait for other sessions.
  #isAwaited(): boolean {
    return this.#parts.log.waiting().some(({ from }) => from === 'operator');
  }

  #isReady(): boolean {
    const { parts, log, current } = this.#parts;
    return (
      !current.isBusy &&
      // Anything else was left by a fluxd that is gone, and has to be put right first.
      log.state()?.doing === 'none' &&
      log.isOurs() &&
      !log.isDeleted() &&
      !log.needsWorktree() &&
      !lacksFeature(parts)
    );
  }

  // The message that is to get a turn now.
  #due(): GivenMessage['item'] | undefined {
    if (!this.#isReady() || this.#parts.log.state()?.why === 'context_full') return undefined;
    return this.#steering.waiting.due()[0] ?? this.#wake.due();
  }

  async #look(isAsked: boolean): Promise<void> {
    const { current, process, compacting, isOver, isBroken, dropUnagreed } = this.#parts;
    const { gate } = current;
    this.#isLooking = true;
    // An agent that is being ended may take a while, and no other can start until it is gone.
    if (process.ending) await process.ending;
    const [looked] = await Promise.all([gate.look(), compacting.measured()]);
    const waking = this.#parts.parts.waking();
    if (waking) await waking;
    if (process.ending) await process.ending;
    this.#isLooking = false;
    if (isBroken() || this.#parts.parts.isPaused() || (!isOver() && dropUnagreed())) {
      this.#isAsked ||= isAsked;
      return;
    }
    // Much can have happened meanwhile.
    if (isOver() || !this.#isDue()) return;
    try {
      const verdict = current.judge(looked, process.agreed);
      if (verdict.go) {
        this.#isAsked = false;
        if (this.#mayBegin()) await this.#goOn(verdict, looked);
        return;
      }
      this.#wait(verdict, looked);
      if (this.#isAsked) await this.next(true);
    } catch (error) {
      this.#parts.parts.trouble(error);
    }
  }

  // Who has an account may still have to wait for its place among all that got one just now.
  #mayBegin(): boolean {
    const { log, row } = this.#parts;
    return this.#due() === undefined || this.#isAwaited() || row.mayBegin(log);
  }

  // Compacts first if that is due. The session looks again once it is over.
  async #goOn(verdict: MayGo, looked: Looked): Promise<void> {
    const { compacting, current, process, settle } = this.#parts;
    const item = this.#due();
    if (!compacting.isDue(item?.id)) {
      if (item) await this.#begin(item, verdict, looked);
      return;
    }
    const { agreed, payer } = verdict;
    const start = async (): Promise<Session | undefined> => {
      process.expectHistory();
      current.noBackground();
      // Or the start would be held against whoever paid for the last turn, and taken back each time.
      current.paidBy({ payer, entries: current.gate.beforeItWorks(verdict) });
      const session = await this.#start({ agreed, payer, looked });
      if (session === 'taken back') return undefined;
      // It was started with the model that is chosen by now. What it holds may be too large for that
      // one, and then the one before is to compact it.
      const due = settle();
      if (due) await due;
      return process.session === session ? session : undefined;
    };
    await compacting.run({ agreed, message: item?.id, start });
  }

  // Nothing was sent, and the message still waits.
  #wait({ state, entries, isManaged }: MustWait, { trouble, isUnusable }: Looked): void {
    const { log, current, end, row } = this.#parts;
    if (isManaged) end();
    if (state.run === 'waiting_for_account') row.refused(log.session);
    const change = { ...state, ...(isManaged && { background: null }) };
    // What is wrong with its agent the box says with that, and only for as long as it is so.
    const drafts = [
      ...entries,
      ...whyItWaits(log, change, isUnusable === true ? undefined : trouble),
    ];
    if (drafts.length > 0) current.write(drafts);
    // Only now, or nobody would hear of it for a while if it could not be written.
    current.gate.shut();
  }

  async #begin(due: GivenMessage['item'], verdict: MayGo, looked: Looked): Promise<void> {
    const { log, current, process } = this.#parts;
    const filled = this.#wake.filled(due);
    if (!filled) return;
    const { item, beside } = filled;
    const { agreed, payer } = verdict;
    const files = item.message && this.#steering.waiting.take(item.message);
    if (!files) return;
    const isStart = !process.isFor(agreed) || process.isOutdated;
    const lost = process.agreed && isStart ? turnEntries.lost(log) : [];
    process.expectHistory();
    const { due: toKnow, old } = this.#steering.waiting.toKnow(item);
    const entries = [...verdict.entries, ...lost, ...old.map((one) => turnEntries.drop(log, one))];
    const { note } = files;
    const given = current.begin({ ...verdict, item, entries, isStart, note, toKnow, beside });
    if (!given) return;
    this.#parts.row.leave(log.session);
    await this.#give(given, { agreed, payer, looked }, isStart);
  }

  async #give(given: GivenMessage, how: Judged, isStart: boolean, isFresh = false): Promise<void> {
    const { current, process, settle, fail, stopped } = this.#parts;
    const { turn } = current;
    try {
      const session = isStart ? await this.#start(how) : process.session;
      if (session === 'taken back') {
        await this.#takenBack();
        return;
      }
      // The turn is to run on what is chosen by now, its first request too.
      const due = settle();
      if (due) await due;
      const waking = this.#parts.parts.waking();
      if (waking) await waking;
      // It is gone, or fluxd is ending, or the turn was closed already.
      if (!session || process.session !== session || current.turn !== turn) return;
      if (current.isStopping) {
        await stopped();
        return;
      }
      // The last look at it. Nothing may be waited for from here until it is sent.
      if (!current.mayGoOn(how.agreed)) {
        await this.#takenBack();
        return;
      }
      const { id } = given.item;
      const { text, pictures, entries } = this.#messageOf(given);
      // Before they are sent: what was not read after all is known by its message.
      if (entries.length > 0) current.write(entries);
      void process.tellOfTools();
      const answer = session.send({ id, text, pictures });
      if (answer === 'resume-first' && !isFresh) {
        // It dropped this message before, as at a Stop, and only another process takes it again.
        current.noBackground();
        await process.end();
        await this.#give(given, how, true, true);
        return;
      }
      given.sent = true;
      // All that waited beside it goes into the same turn.
      if (answer === 'given') await this.steer();
      else await fail(`The agent did not take the message: ${answer}`);
    } catch (error) {
      // Its turn may be over by now, and a later one has nothing to do with it.
      if (current.turn === turn) await this.#notGiven(error, how.looked);
    }
  }

  #messageOf(given: GivenMessage): ReturnType<typeof messageOf> {
    const { parts, log, process } = this.#parts;
    const { hasReadNothing } = process;
    return messageOf({ parts, log, waiting: this.#steering.waiting, hasReadNothing }, given);
  }

  // Nothing if it was let go of meanwhile.
  async #start(how: Judged): Promise<Session | 'taken back' | undefined> {
    const { agreed } = how;
    const { log, current, process, isOver } = this.#parts;
    await process.end();
    // Can take seconds, so it comes before the question, and not after it in the start.
    await process.tidyUp();
    current.processGone();
    const isSame = await current.gate.isSame(how);
    if (isOver()) return undefined;
    if (!isSame || !current.mayGoOn(agreed)) return 'taken back';
    const started = await process.start(agreed);
    if (!started) return undefined;
    current.startedFor(how.payer.account);
    this.#hasChanged = false;
    this.#parts.started(started);
    if (started.isLost) current.write(turnEntries.lostHistory(log));
    return started.session;
  }

  // The person chose something else while the agent started. The message was not sent, and goes the
  // way that is agreed to now.
  async #takenBack(): Promise<void> {
    const { current, fail, stopped } = this.#parts;
    if (current.isStopping) await stopped();
    else await fail('Who pays was changed while the agent started, so it was ended.', true);
  }

  async #notGiven(error: unknown, looked: Looked): Promise<void> {
    const { current, fail, stopped } = this.#parts;
    // Whoever stopped it does not want it tried again, and need not hear why it did not start.
    if (current.isStopping) {
      await stopped();
      return;
    }
    if (!(error instanceof SignInChangedError)) {
      await fail(textOf(error));
      return;
    }
    // Between the look and the start. A second look tells the person what it is, but not for ever.
    const isFirst = !this.#hasChanged;
    this.#hasChanged = true;
    await fail(SignInGate.placed(error.message, looked), isFirst);
  }
}
