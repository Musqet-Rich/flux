import type { Draft } from '../log/log-store.ts';
import type { Leaving } from '../repos/leave-worktree.ts';
import { ignoredFiles } from './ignored-files.ts';
import { mayLeave } from './may-leave.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import type { Step } from './stop-task.ts';
import { turnEntries } from './turn-entries.ts';
import { whyWorktreeStays } from './why-worktree-stays.ts';
import { writeEntries } from './write-entries.ts';

export interface WorktreeRemovalParts {
  readonly parts: SessionParts;
  readonly log: SessionLog;
  // Whether no turn runs, and nothing of one is left to put right.
  readonly isFree: () => boolean;
  // Ends the agent, which works in that folder. Resolves once it is gone, and never rejects.
  readonly leave: () => Promise<void> | undefined;
  // It is over, whatever came of it, and a message may wait by now.
  readonly over: () => void;
}

// Who wants it: a person, who is told what came of it, or Flux itself, which only tells if it is done.
export interface RemovalAsked {
  readonly command?: string;
  // The session is being erased, so what is in its queue waits for nobody, unless it was brought back.
  readonly isErased?: boolean;
  // It was settled by hand, so only what was merged counts as safe, and only for as long as it is settled.
  readonly isSettled?: boolean;
  // Hears why it stays, or nothing if it is gone.
  readonly told?: (why: string | undefined) => void;
}

const resultOf = ({ command }: RemovalAsked, isDone: boolean): Draft[] =>
  command === undefined
    ? []
    : [
        {
          kind: 'command.result',
          body: isDone
            ? { id: command, state: 'done', code: null }
            : { id: command, state: 'failed', code: 'not_possible' },
        },
      ];

// Removes the worktree of a session (4-session-life, 2.3). While it is at it no turn starts. All is
// looked at once before the agent is ended, and once more after that. Then the folder is moved out of
// the way and the log says so, in one go: a message that is in the log by then keeps the folder, and
// one that comes later gets a new one. Only after that is anything deleted.
export class WorktreeRemoval {
  readonly #its: WorktreeRemovalParts;
  // Never rejects.
  #running: Promise<void> | undefined;
  // Nothing may be written any more, as fluxd is ending.
  #isOver = false;

  constructor(its: WorktreeRemovalParts) {
    this.#its = its;
  }

  // Until it is over, whatever comes of it.
  get underWay(): Promise<void> | undefined {
    return this.#running;
  }

  // Nothing if the session itself is in the way, which must have no turn.
  step(asked: RemovalAsked): Step | undefined {
    if (this.#running || this.#isOver || this.#why(asked) !== undefined) return undefined;
    return {
      entries: [],
      after: () => {
        this.#running = this.#remove(asked);
      },
    };
  }

  // Somebody deleted the folder by hand, and a message waits. It counts as removed, so it is made
  // again (4-session-life, 2.3).
  noteLost(): void {
    const { parts, log, isFree } = this.#its;
    const had = whyWorktreeStays.had(log);
    const isWanted = log.waiting().length > 0 && log.state()?.doing === 'none' && isFree();
    if (!had || !isWanted || !log.isOurs() || log.isDeleted()) return;
    try {
      if (!parts.repos.isGone(had.folder)) return;
      writeEntries(parts, [log.change({ folder: null })]);
      // Nobody waits for it, and it comes before the next one is made in this repo.
      void parts.repos.forget(had.folder);
    } catch (error) {
      parts.trouble(error);
    }
  }

  // Whoever looks has to be told to end by then, or this waits until it is done.
  async close(): Promise<void> {
    this.#isOver = true;
    await this.#running;
  }

  #why(asked: RemovalAsked): string | undefined {
    const { parts, log, isFree } = this.#its;
    if (!log.isOurs()) return 'The session is on another box.';
    if (asked.isErased === true && !log.isDeleted()) return 'The session was brought back.';
    return isFree() ? whyWorktreeStays.why(parts, log, asked) : 'The agent is at work.';
  }

  async #remove(asked: RemovalAsked): Promise<void> {
    const { parts, over } = this.#its;
    try {
      const why = await this.#try(asked);
      if (why !== undefined && !this.#isOver) this.#stays(asked, why);
      asked.told?.(why);
    } catch (error) {
      parts.trouble(error);
      asked.told?.('This box could not remove it.');
    }
    this.#running = undefined;
    over();
  }

  // Gives back why it stays, if it does.
  async #try(asked: RemovalAsked): Promise<string | undefined> {
    const { parts, log, leave } = this.#its;
    const before = await mayLeave(log, parts.repos, asked.isSettled);
    if ('why' in before) return before.why;
    const why = this.#why(asked);
    if (why !== undefined || this.#isOver) return why;
    await leave();
    try {
      await parts.endLeftovers(log.session);
    } catch {
      return 'Something that the agent started does not end.';
    }
    const now = await mayLeave(log, parts.repos, asked.isSettled);
    if ('why' in now) return now.why;
    // From here on nothing else happens in fluxd until it is written.
    const whyNow = this.#why(asked);
    if (whyNow !== undefined || this.#isOver) return whyNow;
    await this.#take(asked, now);
    return undefined;
  }

  #take(
    asked: RemovalAsked,
    { take, ignored }: Extract<Leaving, { ignored: unknown }>,
  ): Promise<void> {
    const { parts, log } = this.#its;
    const { branch = '' } = whyWorktreeStays.had(log) ?? {};
    log.renewTerm();
    const taken = take();
    try {
      const text = `The worktree was removed. Its branch "${branch}" stays in the repo, and the next message makes a new worktree.${ignoredFiles.words(ignored)}`;
      writeEntries(parts, [
        turnEntries.note(log, text),
        log.change({ folder: null }),
        ...resultOf(asked, true),
      ]);
    } catch (error) {
      taken.back();
      throw error;
    }
    // Not waited for: with many files it takes a while, and nobody needs it.
    void taken.clear();
    return taken.forget();
  }

  #stays(asked: RemovalAsked, why: string): void {
    if (asked.command === undefined) return;
    const { parts, log } = this.#its;
    writeEntries(parts, [
      ...(log.isOurs() ? [turnEntries.note(log, `The worktree was not removed. ${why}`)] : []),
      ...resultOf(asked, false),
    ]);
  }
}
