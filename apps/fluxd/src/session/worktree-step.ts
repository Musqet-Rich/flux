import type { Draft } from '../log/log-store.ts';
import { RepoError } from '../repos/repo-error.ts';
import { whyNoWorktree } from '../repos/why-no-worktree.ts';
import { lacksFeature } from './lacks-feature.ts';
import { leftovers } from './leftovers.ts';
import { type SessionLog, sessionLog } from './session-log.ts';
import { sessionNames } from './session-names.ts';
import type { SessionParts } from './session-parts.ts';
import { turnEntries } from './turn-entries.ts';
import { writeEntries } from './write-entries.ts';

const underWay = { run: 'working', why: null, doing: 'worktree' } as const;

// Gives a session its worktree before its first turn (4-session-life, 3.1 and 3.5): that it is under
// way is written first, then it is made, then all that came of it is written in one go. A fluxd that
// ends meanwhile writes nothing, and the next one begins again.
export class WorktreeStep {
  readonly #parts: SessionParts;
  readonly #log: SessionLog;
  // It has a folder now, so its first turn may be due.
  readonly #made: () => void;
  // Never rejects.
  #running: Promise<void> | undefined;
  // What another fluxd had started for it is gone.
  #isAlone = false;
  // Nothing may be written any more, as fluxd is ending.
  #isOver = false;
  // What came of it, if that could not be written yet.
  #unwritten: { entries: readonly Draft[]; isMade: boolean } | undefined;

  constructor(parts: SessionParts, session: string, made: () => void) {
    this.#parts = parts;
    this.#log = sessionLog(parts, session);
    this.#made = made;
  }

  // Begins, if a worktree is to be made now. One that failed is tried again only if somebody asks for
  // it.
  next(again: boolean): void {
    if (this.#running || this.#isOver) return;
    if (this.#unwritten) this.#write();
    else if (this.#isDue(again) && this.#begin()) this.#running = this.#make();
  }

  // Whoever makes it has to be told to end by then, or this waits until it is done.
  async close(): Promise<void> {
    this.#isOver = true;
    await this.#running;
  }

  #isDue(again: boolean): boolean {
    const log = this.#log;
    const doing = log.state()?.doing;
    return (
      (doing === 'worktree' || (doing === 'none' && again)) &&
      log.needsWorktree() &&
      log.isOurs() &&
      !log.isDeleted() &&
      !lacksFeature(this.#parts)
    );
  }

  // Writes that it is under way, if that is not there already. Gives back whether it is.
  #begin(): boolean {
    const { run, why, doing } = this.#log.state() ?? {};
    this.#log.renewTerm();
    if (doing === 'worktree' && run === 'working' && (why ?? null) === null) return true;
    try {
      writeEntries(this.#parts, [this.#log.change(underWay)]);
      return true;
    } catch (error) {
      this.#parts.trouble(error);
      return false;
    }
  }

  async #make(): Promise<void> {
    const log = this.#log;
    try {
      this.#unwritten = { entries: await this.#result(), isMade: true };
    } catch (error) {
      const entries = [
        turnEntries.note(log, whyNoWorktree(error)),
        log.change({ run: 'needs_you', why: 'worktree_failed', doing: 'none' }),
      ];
      this.#unwritten = { entries, isMade: false };
    }
    this.#running = undefined;
    // Otherwise it may have failed only because fluxd ends.
    if (!this.#isOver) this.#write();
  }

  async #result(): Promise<Draft[]> {
    const [parts, log] = [this.#parts, this.#log];
    const { session } = log;
    if (!this.#isAlone) await parts.endLeftovers(session);
    this.#isAlone = true;
    const { repo, branch } = log.state() ?? {};
    if (!repo) throw new RepoError('It is not known any more which repo it is to work in.');
    const made = await parts.repos.worktree({
      session: sessionNames.forAgent(session),
      term: log.term(),
      repo,
      branch: branch ?? undefined,
      mark: leftovers.environment(session),
    });
    return [
      turnEntries.note(log, made.text),
      log.change({
        run: 'finished',
        why: null,
        doing: 'none',
        folder: made.folder,
        repo: made.repo,
        branch: made.branch,
      }),
    ];
  }

  // Also if the session was deleted meanwhile, as it may be brought back.
  #write(): void {
    if (!this.#unwritten) return;
    const { entries, isMade } = this.#unwritten;
    try {
      if (this.#log.isOurs()) writeEntries(this.#parts, entries);
      this.#unwritten = undefined;
    } catch (error) {
      this.#parts.trouble(error);
      return;
    }
    if (isMade) this.#made();
  }
}
