import type { Draft } from '../log/log-store.ts';
import { lacksFeature } from './lacks-feature.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { sessionWorktree, type WorktreeOutcome } from './session-worktree.ts';
import { worktreeDue } from './worktree-due.ts';
import { worktreeEntries } from './worktree-entries.ts';
import { type RemovalAsked, WorktreeRemoval } from './worktree-removal.ts';
import { writeEntries } from './write-entries.ts';

export interface WorktreeStepParts {
  readonly parts: SessionParts;
  readonly log: SessionLog;
  // Whether no turn runs, and nothing of one is left to put right.
  readonly isFree: () => boolean;
  // Ends the agent, which works in the old folder. Resolves once it is gone, and never rejects.
  readonly leave: () => Promise<void> | undefined;
  // It has a folder now, so its next turn may be due.
  readonly made: () => void;
  // One was to be removed, and whatever came of it, a message may wait by now.
  readonly over: () => void;
}

export type { RemovalAsked };

const underWay = { run: 'working', why: null, doing: 'worktree' } as const;

// Gives a session its worktree, before its first turn or after the one in which its agent asked for it
// (4-session-life, 3.1 and 3.5): that it is under way is written first, then the agent is ended and
// the worktree made, then all that came of it is written in one go. A fluxd that ends meanwhile
// writes nothing, and the next one begins again.
export class WorktreeStep {
  // Takes it away again. While that is under way nothing else may begin.
  readonly removal: WorktreeRemoval;
  readonly #its: WorktreeStepParts;
  // Never rejects.
  #running: Promise<void> | undefined;
  // Nothing may be written any more, as fluxd is ending.
  #isOver = false;
  // What came of it, if that could not be written yet.
  #unwritten: WorktreeOutcome | undefined;

  constructor(its: WorktreeStepParts) {
    this.#its = its;
    this.removal = new WorktreeRemoval(its);
  }

  // Begins, if a worktree is to be made now. One that failed is tried again only if somebody asks for
  // it.
  next(again: boolean): void {
    if (this.#running || this.#isOver) return;
    if (again) this.removal.noteLost();
    if (this.#unwritten) this.#write(this.#unwritten);
    else if (this.#isDue(again) && this.#begin()) this.#running = this.#make();
  }

  // Whoever makes it has to be told to end by then, or this waits until it is done.
  async close(): Promise<void> {
    this.#isOver = true;
    await Promise.all([this.#running, this.removal.close()]);
  }

  #isDue(again: boolean): boolean {
    const { parts, log, isFree } = this.#its;
    return (
      worktreeDue.isDue(log, again) &&
      isFree() &&
      log.isOurs() &&
      !log.isDeleted() &&
      !lacksFeature(parts)
    );
  }

  // Would be made without anybody asking for it.
  get isDue(): boolean {
    return worktreeDue.isDue(this.#its.log, false);
  }

  // One is being made.
  get isRunning(): boolean {
    return this.#running !== undefined || this.#unwritten !== undefined;
  }

  get isAwaited(): boolean {
    return worktreeDue.isAwaited(this.#its.log);
  }

  // Whether one is being made, or what came of it is still to be written.
  get isUnderWay(): boolean {
    return this.#running !== undefined || this.#unwritten !== undefined;
  }

  // Tells the agent that what it had left running goes with it.
  leaves(): Draft[] {
    const { parts, log } = this.#its;
    return worktreeEntries.leaves(log, parts.newId);
  }

  // Writes that it is under way, if that is not there already. Gives back whether it is.
  #begin(): boolean {
    const { parts, log } = this.#its;
    const { run, why, doing } = log.state() ?? {};
    log.renewTerm();
    if (doing === 'worktree' && run === 'working' && (why ?? null) === null) return true;
    try {
      writeEntries(parts, [...this.leaves(), log.change(underWay)]);
      return true;
    } catch (error) {
      parts.trouble(error);
      return false;
    }
  }

  async #make(): Promise<void> {
    const { parts, log, leave } = this.#its;
    await leave();
    const outcome = await sessionWorktree(parts, log);
    this.#running = undefined;
    this.#unwritten = outcome;
    // Otherwise it may have failed only because fluxd ends.
    if (!this.#isOver) this.#write(outcome);
  }

  // Also if the session was deleted meanwhile, as it may be brought back. The queue can have changed
  // as well, so what is written goes by the log as it is now.
  #write(outcome: WorktreeOutcome): void {
    const { parts, log, made } = this.#its;
    try {
      const entries =
        'made' in outcome
          ? worktreeEntries.made(log, outcome.made, parts.newId())
          : worktreeEntries.failed(log, outcome.why);
      if (log.isOurs()) writeEntries(parts, entries);
      this.#unwritten = undefined;
    } catch (error) {
      parts.trouble(error);
      return;
    }
    if ('made' in outcome) made();
  }
}
