import type { Draft } from '../log/log-store.ts';
import type { WorktreeMade } from '../repos/open-repos.ts';
import { whyNoWorktree } from '../repos/why-no-worktree.ts';
import { isWorktreeDue } from './is-worktree-due.ts';
import { lacksFeature } from './lacks-feature.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { sessionWorktree } from './session-worktree.ts';
import { worktreeEntries } from './worktree-entries.ts';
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
}

type Outcome = { readonly made: WorktreeMade } | { readonly why: string };

const underWay = { run: 'working', why: null, doing: 'worktree' } as const;

// Gives a session its worktree, before its first turn or after the one in which its agent asked for it
// (4-session-life, 3.1 and 3.5): that it is under way is written first, then the agent is ended and
// the worktree made, then all that came of it is written in one go. A fluxd that ends meanwhile
// writes nothing, and the next one begins again.
export class WorktreeStep {
  readonly #its: WorktreeStepParts;
  // Never rejects.
  #running: Promise<void> | undefined;
  // Nothing may be written any more, as fluxd is ending.
  #isOver = false;
  // What came of it, if that could not be written yet.
  #unwritten: Outcome | undefined;

  constructor(its: WorktreeStepParts) {
    this.#its = its;
  }

  // Begins, if a worktree is to be made now. One that failed is tried again only if somebody asks for
  // it.
  next(again: boolean): void {
    if (this.#running || this.#isOver) return;
    if (this.#unwritten) this.#write(this.#unwritten);
    else if (this.#isDue(again) && this.#begin()) this.#running = this.#make();
  }

  // Whoever makes it has to be told to end by then, or this waits until it is done.
  async close(): Promise<void> {
    this.#isOver = true;
    await this.#running;
  }

  #isDue(again: boolean): boolean {
    const { parts, log, isFree } = this.#its;
    return (
      isWorktreeDue(log, again) &&
      isFree() &&
      log.isOurs() &&
      !log.isDeleted() &&
      !lacksFeature(parts)
    );
  }

  // Whether an agent that still holds a message has to go to another folder before it reads that.
  // However its last turn ended: it would not wait for the person. Only a Stop takes the message from it.
  get isAwaited(): boolean {
    const { log } = this.#its;
    const { doing, turn } = log.state() ?? {};
    const mayRead = turn?.how !== 'stopped' || log.waiting().length > 0;
    return log.needsWorktree() && doing === 'none' && mayRead && log.isOurs();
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
    let outcome: Outcome;
    try {
      await leave();
      outcome = { made: await sessionWorktree(parts, log) };
    } catch (error) {
      outcome = { why: whyNoWorktree(error) };
    }
    this.#running = undefined;
    this.#unwritten = outcome;
    // Otherwise it may have failed only because fluxd ends.
    if (!this.#isOver) this.#write(outcome);
  }

  // Also if the session was deleted meanwhile, as it may be brought back. The queue can have changed
  // as well, so what is written goes by the log as it is now.
  #write(outcome: Outcome): void {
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
