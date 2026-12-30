import type { AgentEvent } from '../agent/agent.ts';
import { EntryRefusedError } from '../log/entry-refused-error.ts';
import { AgentProcess } from './agent-process.ts';
import { type Broken, type CameBack, CurrentTurn } from './current-turn.ts';
import { ModelChoice } from './model-choice.ts';
import { type Away, type SessionLog, sessionLog } from './session-log.ts';
import type { AgentHere, SessionParts } from './session-parts.ts';
import { type RemovalAsked, type StepsBetween, stepsBetween } from './steps-between.ts';
import { type Step, stopTask } from './stop-task.ts';
import { TurnStart } from './turn-start.ts';

interface Cutting {
  readonly text?: string;
  readonly goOn?: boolean | undefined;
  // What was in the queue when it went wrong. At a Stop all was held, so what waits came after it.
  readonly waited?: Readonly<ReturnType<SessionLog['waiting']>>;
}

const notStored = 'Something of this session could not be stored, so the agent was ended.';
const wasEnded = 'fluxd was ended during this turn, and the agent with it.';
const wasAway = 'This computer was away during this turn, so the agent was ended.';
const noPermission = 'Nobody can be asked for permission here. Ask in the chat, and end your turn.';

// Runs one session: each step is written down, then done, then its result is written
// (4-session-life, 3.2). Every write and every event is dealt with in one go, so no two steps of
// a session mix. Sessions know nothing of each other.
export class SessionRunner {
  readonly #parts: SessionParts;
  readonly #log: SessionLog;
  readonly #current: CurrentTurn;
  readonly #process: AgentProcess;
  readonly #choice: ModelChoice;
  readonly #start: TurnStart;
  readonly #between: StepsBetween;
  // From when a turn goes wrong until it is closed in the log.
  #isCutting = false;
  // Something was left open, by a write that failed or by a fluxd that is gone. Set until that is
  // put right.
  #broken: Broken | undefined;
  // It has looked for what a fluxd that is gone left open.
  #hasTakenUp = false;
  // Somebody asked for it to go on after a turn went wrong, and that is not closed yet.
  #isWanted = false;
  // The box was away, and the person has yet to be asked. Until that is written nothing goes on.
  #away: CameBack | undefined;
  // It writes no more, as fluxd is ending.
  #isOver = false;
  // Every step that waits for the agent. It never rejects.
  #step: Promise<void> = Promise.resolve();

  constructor(parts: SessionParts, here: AgentHere, session: string) {
    this.#parts = parts;
    this.#log = sessionLog(parts, session);
    this.#current = new CurrentTurn(parts, here, this.#log);
    this.#process = new AgentProcess(parts, here, this.#log, {
      hear: (event) => {
        this.#hear(event);
      },
      mayAsk: () => this.#canStop(),
    });
    this.#choice = new ModelChoice({
      log: parts.log,
      session: this.#log,
      ownModel: here.ownModel,
      tell: (text) => this.#tell(text),
    });
    this.#between = this.#steps(here.agent.features.compact);
    this.#start = new TurnStart({
      parts,
      log: this.#log,
      current: this.#current,
      process: this.#process,
      compacting: this.#between.compacting,
      features: here.agent.features,
      started: (started) => {
        this.#choice.started(started);
      },
      settle: () => this.#choice.apply(this.#process.session, true),
      isOver: () => this.#isOver,
      isBroken: () => this.#broken !== undefined,
      dropUnagreed: () => this.#dropUnagreed(),
      end: () => {
        this.#end();
      },
      fail: (text, goOn) => this.#cut('failed', { text, goOn }),
      stopped: () => this.#cut('stopped'),
    });
  }

  #steps(canCompact: boolean): StepsBetween {
    return stepsBetween({
      parts: this.#parts,
      log: this.#log,
      current: this.#current,
      process: this.#process,
      choice: this.#choice,
      canCompact,
      hasTakenUp: () => this.#hasTakenUp,
      isIdle: () => !this.#broken && !this.#isCutting && !this.#current.isBusy,
      next: (again) => {
        this.next(again);
      },
      giveUp: (error) => {
        this.#giveUp(error);
      },
      dropAgent: () => {
        this.#dropAgent();
      },
    });
  }

  // Starts the next turn, if one is due and none runs. `again`: somebody just asked for it, so
  // what kept the last one from starting is looked at anew.
  next(again = false): void {
    if (this.#isOver || this.#parts.waking() || !this.#takeUp()) return;
    if (this.#broken) this.#mend(this.#broken);
    // It looks again when that is over.
    if (this.#between.worktree.removal.underWay) return;
    this.#between.compacting.next();
    if (this.#between.compacting.isUnderWay) return;
    if (!this.#current.isBusy && this.#log.isOurs()) this.#log.renewTerm();
    if (this.#away) this.#askFirst(this.#away);
    if (this.#away) return;
    // What became of one is written also if the session is deleted by now.
    if (!this.#current.gate.isPausing) this.#between.worktree.next(again);
    if (this.#log.isDeleted()) {
      this.#leave();
      return;
    }
    if (!this.#dropUnagreed()) this.#dropForWorktree();
    this.#alsoWait(this.#choice.apply(this.#process.session, !this.#current.isBusy));
    const word = this.#start.word();
    if (word !== undefined) this.#tell(word);
    this.#alsoWait(this.#start.steer());
    this.#alsoWait(this.#start.next(again));
  }

  // The person lets go of what is held. If a turn that went wrong is still to be closed, that is not
  // to hold it again. A new message is no such word, as that person may not know what went wrong.
  goOn(): void {
    this.#isWanted = this.#isCutting || !this.#hasTakenUp;
    this.next(true);
  }

  // The box was away: what is under way or waits is for the person to let go on.
  ask(away: Away): void {
    this.#away = { ...away, waited: this.#log.waiting() };
    this.next();
  }

  // Goes on with what waited only for a time, if that is over by now.
  retry(): void {
    if (this.#current.isTimeUp) this.next();
  }

  // Until that is written. A fluxd that ends before has to ask again.
  get isToAsk(): boolean {
    return this.#away !== undefined;
  }

  // What it takes to stop this turn. Nothing if it does not run any more.
  stop(turn: string, command: string): Step | undefined {
    // Between two turns it is named by the last one.
    if (!this.#current.turn && this.#log.state()?.turn?.id === turn) {
      return this.#between.compacting.stop(command);
    }
    if (this.#current.turn?.id !== turn || !this.#canStop()) return undefined;
    return this.#stopping(command);
  }

  // The same for something that the agent left running.
  stopTask(task: string, command: string): Step | undefined {
    const { session } = this.#process;
    const isHere = this.#log.state()?.background?.some(({ id }) => id === task);
    if (!session || isHere !== true) return undefined;
    return stopTask(this.#parts, session, { task, command, isOver: () => this.#isOver });
  }

  // What it takes to remove its worktree. Nothing if the session itself is in the way.
  removeWorktree(asked: RemovalAsked): Step | undefined {
    if (this.#isOver || !this.#takeUp()) return undefined;
    return this.#between.worktree.removal.step(asked);
  }

  // Whether nothing is under way, so that its agent can be told to begin anew.
  isResting(): boolean {
    return !this.#isOver && this.#takeUp() && this.#between.isResting();
  }

  // Whether no agent of it is here either.
  get isAtRest(): boolean {
    return this.#between.isAtRest();
  }

  // Until the removal of its worktree is over, if one is under way.
  get removing(): Promise<void> | undefined {
    return this.#between.worktree.removal.underWay;
  }

  // Ends the agent. A turn that runs stays open in the log, as after a crash.
  async close(): Promise<void> {
    this.#isOver = true;
    this.#between.compacting.close();
    await Promise.all([this.#process.end(), this.#between.worktree.close(), this.#step]);
  }

  // What a fluxd that is gone left open is closed like a turn that could not be written. Gives back
  // whether it could be looked at, as nothing may be done before that.
  #takeUp(): boolean {
    if (this.#hasTakenUp || !this.#log.isOurs()) return true;
    try {
      const left = this.#process.leftOpen();
      if (this.#current.takeUp(left) || this.#log.state()?.background) {
        this.#broken = { waited: this.#log.waiting(), text: wasEnded };
        // What the agent had started lives on, and maybe the agent.
        this.#alsoWait(this.#process.tidyUp());
      }
      if (this.#between.compacting.takeUp()) this.#alsoWait(this.#process.tidyUp());
      this.#hasTakenUp = true;
      // There may be nothing to close.
      this.#isWanted &&= this.#current.isBusy;
    } catch (error) {
      this.#parts.trouble(error);
    }
    return this.#hasTakenUp;
  }

  // Closes a turn that could not be written, as after a crash and once a write works (1-log, 3.5).
  // Between turns, a message that the agent still held gets one, and background work is gone.
  #mend(broken: Broken): void {
    this.#broken = undefined;
    if (this.#current.isBusy) {
      // A deleted session does not go on by itself.
      const isStopped = this.#current.isStopping || this.#log.isDeleted();
      const { text, waited } = broken;
      this.#alsoWait(
        this.#cut(isStopped ? 'stopped' : 'cut', { text, ...(!isStopped && { waited }) }),
      );
      return;
    }
    try {
      this.#current.noBackground();
    } catch (error) {
      this.#broken = broken;
      this.#parts.trouble(error);
    }
  }

  #askFirst(away: CameBack): void {
    const isLive = this.#log.isOurs() && !this.#log.isDeleted();
    if (isLive && this.#current.isBusy) {
      // What closes it already asks as well, and after a Stop there is nothing left to ask.
      const isClosing = this.#isCutting || this.#current.isStopping;
      if (!isClosing) this.#alsoWait(this.#cut('cut', { text: wasAway, waited: away.waited }));
      return;
    }
    // Its folder is there in a moment, and what comes of that is to be written first.
    if (isLive && this.#between.worktree.isRunning) return;
    try {
      if (isLive) this.#current.askFirst(away, this.#between.worktree.isDue);
      this.#away = undefined;
    } catch (error) {
      this.#parts.trouble(error);
    }
  }

  // Between turns, an agent is ended that was started with something the person has taken back, or
  // on an account that is not picked any more, or whose context was cleared. Otherwise its own turns
  // would go on with it. Gives back whether it was, and then the session looks again once it is gone.
  #dropUnagreed(): boolean {
    const { agreed, isCleared } = this.#process;
    if (!agreed || this.#current.turn || this.#isCutting) return false;
    if (!isCleared && this.#current.mayGoOn(agreed)) return false;
    if (this.#current.holdsMessages) {
      // It would open a turn with them by itself.
      this.#alsoWait(this.#cut('cut', { text: 'Who pays was changed, so the agent was ended.' }));
      return true;
    }
    this.#dropAgent();
    return true;
  }

  // Ends the agent, and all that it had left running.
  #dropAgent(): void {
    try {
      this.#current.noBackground();
      this.#end();
    } catch (error) {
      this.#giveUp(error);
    }
  }

  // An agent that still holds a steer would open a turn with it by itself, in the old folder, though a
  // worktree is due. The steer goes to it in the new one.
  #dropForWorktree(): void {
    const isHeld = this.#current.holdsMessages && !this.#current.turn && !this.#isCutting;
    if (!isHeld || !this.#between.worktree.isAwaited) return;
    try {
      this.#current.write(this.#between.worktree.leaves());
    } catch (error) {
      this.#giveUp(error);
      return;
    }
    this.#alsoWait(this.#cut('cut', { text: 'The agent goes on in its own worktree.' }));
  }

  #hear(event: AgentEvent): void {
    try {
      this.#deal(event);
    } catch (error) {
      // No later try can mend what the log refuses. What was written before it stands.
      if (this.#current.turn && error instanceof EntryRefusedError) {
        this.#parts.trouble(error);
        this.#alsoWait(this.#cut('failed', { text: error.message }));
      } else {
        this.#giveUp(error);
      }
    }
  }

  #deal(event: AgentEvent): void {
    const { compacting } = this.#between;
    switch (event.kind) {
      case 'permission-asked':
        // It is started so that it never asks. If it does, no answer would leave it waiting.
        this.#process.session?.answer(event.id, { allow: false, reason: noPermission });
        return;
      case 'turn-opened':
        // What came since the last one ended goes into it, unless it is to be stopped.
        this.#alsoWait(this.#current.opened(event.by) ? this.#halt() : this.#start.steer());
        return;
      case 'turn-ended':
        this.#turnEnded(event);
        return;
      case 'message':
        this.#current.told(event);
        // Between turns it may have been the last that the agent held.
        if (event.state !== 'waiting' && !this.#current.isBusy) this.next();
        return;
      case 'compacted':
        // Whoever asked for it writes what came of it.
        if (!compacting.isUnderWay) compacting.heard(event.before, event.after);
        this.#choice.mayFit();
        this.next();
        return;
      case 'exited':
        this.#exited(event.reason);
        return;
      case 'text-part':
      case 'text':
      case 'tool-started':
      case 'tool-ended':
      case 'background':
      case 'published':
      case 'answering':
        this.#current.hear(event);
        break;
      case 'model':
    }
  }

  #turnEnded(event: Extract<AgentEvent, { kind: 'turn-ended' }>): void {
    this.#current.ended(event);
    this.#process.turnEnded();
    this.#choice.mayFit();
    this.#between.compacting.noteSize();
    this.next();
  }

  // The process is gone and nobody asked for it.
  #exited(reason: string): void {
    const { isBusy, isStopping } = this.#current;
    if (!isBusy) {
      this.#current.noBackground();
      return;
    }
    const text = isStopping ? 'The agent did not stop, so all it had started was ended.' : reason;
    this.#alsoWait(this.#cut(isStopping ? 'stopped' : 'cut', { text }));
  }

  // Closes a turn that the agent does not close itself. What it has read only its history can
  // tell, and only once the process is gone. `goOn`: what waits need not wait for the person.
  async #cut(
    how: 'cut' | 'failed' | 'stopped',
    { text, goOn = false, waited = how === 'stopped' ? [] : this.#log.waiting() }: Cutting = {},
  ): Promise<void> {
    this.#isCutting = true;
    const { turn } = this.#current;
    try {
      await this.#process.end();
      const history = await this.#process.history();
      // Another one may have closed it meanwhile, after a failed write.
      if (this.#isOver || this.#current.turn !== turn || !this.#current.isBusy) return;
      const hasWaiting = this.#log.waiting().length > 0 || this.#current.isUnread(history);
      const isFree = goOn || (this.#isWanted && hasWaiting);
      this.#current.cut(how, {
        history,
        waited,
        goOn: isFree,
        away: how === 'cut' ? this.#away : undefined,
        ...(text !== undefined && { text }),
      });
      this.#isCutting = false;
      this.#isWanted = false;
      if (how === 'cut') this.#away = undefined;
      this.next(isFree);
    } catch (error) {
      // What waited before the first try to write this still counts.
      this.#broken = { waited, text: text ?? notStored };
      this.#giveUp(error);
    }
  }

  // A turn that went wrong is closed anyway.
  #canStop(): boolean {
    const { turn, isStopping } = this.#current;
    return turn !== undefined && !isStopping && !this.#isCutting;
  }

  #stopping(command?: string): Step {
    return {
      entries: this.#current.stopEntries(),
      after: () => {
        this.#current.stop(command);
        this.#alsoWait(this.#halt());
      },
    };
  }

  // The agent ends its process itself if the turn does not end in time.
  async #halt(): Promise<void> {
    const { session } = this.#process;
    const { turn } = this.#current;
    // One that still starts is given nothing when it is ready.
    if (!session) return;
    await Promise.allSettled([session.stop()]);
    if (this.#process.session !== session || this.#current.turn !== turn) return;
    // It never opened that turn.
    if (this.#current.holdsMessages) await this.#cut('stopped');
    else this.#hear({ kind: 'turn-ended', how: 'stopped', answered: [], usage: [] });
  }

  // A deleted session is stopped, and does not go on by itself if it is brought back (1-log, 3.7).
  #leave(): void {
    if (!this.#log.isOurs() || (this.#current.isBusy && !this.#canStop())) return;
    try {
      if (this.#canStop()) {
        const { entries, after } = this.#stopping();
        this.#current.write(entries);
        after();
        return;
      }
      this.#current.hold();
      this.#current.noBackground();
      this.#end();
    } catch (error) {
      this.#parts.trouble(error);
    }
  }

  // Not if it is over, broken or not ours by now. Whoever wants to tell it tries again.
  #tell(text: string): boolean {
    if (this.#isOver || this.#broken || !this.#log.isOurs()) return false;
    try {
      this.#current.note(text);
      return true;
    } catch (error) {
      this.#parts.trouble(error);
      return false;
    }
  }

  // What the agent did could not be written, so it is ended (1-log, 3.5). The first look after that
  // puts the log right, or a later one.
  #giveUp(error: unknown): void {
    this.#current.turn?.over();
    this.#isCutting = this.#current.isBusy;
    this.#broken ??= { waited: this.#log.waiting(), text: notStored };
    this.#end();
    this.#parts.trouble(error);
  }

  // Ends the agent if it runs, and looks again once it is gone.
  #end(): void {
    const ending = this.#process.end();
    const look = async (): Promise<void> => {
      await ending;
      this.next();
    };
    if (ending) this.#alsoWait(look());
  }

  #alsoWait(other: Promise<void> | undefined): void {
    const before = this.#step;
    this.#step = (async (): Promise<void> => {
      await Promise.all([before, other]);
    })();
  }
}
