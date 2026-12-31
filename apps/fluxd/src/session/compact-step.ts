import type { SessionState } from '@flux/protocol';

import type { AgreedSignIn, AgentSession, CompactResult } from '../agent/agent.ts';
import type { AgentProcess, KnownSize } from './agent-process.ts';
import { compactEntries, type Compacted } from './compact-entries.ts';
import { compactPoint } from './compact-point.ts';
import type { CurrentTurn } from './current-turn.ts';
import type { SessionLog } from './session-log.ts';
import type { Step } from './stop-task.ts';
import { timeLimit } from './time-limit.ts';
import type { WordsAfterCompact } from './words-after-compact.ts';

export interface CompactStepParts {
  readonly log: SessionLog;
  readonly current: CurrentTurn;
  readonly process: AgentProcess;
  readonly afterCompact: WordsAfterCompact;
  // The size to compact at, or nothing for an agent that cannot.
  readonly setting: () => number | undefined;
  // Whether what the session holds is too much for the model that was chosen.
  readonly isTooLarge: () => boolean;
  readonly trouble: (error: unknown) => void;
  // Something could not be written that has to be put right first.
  readonly giveUp: (error: unknown) => void;
  // Ends the agent, and all that it had left running.
  readonly end: () => void;
  // It is over, so the next turn may be due.
  readonly over: () => void;
  // What comes of it if there is no agent that could begin. `hasLost`: it went away by itself.
  readonly notBegun: (asked: Asked | null, hasLost: boolean) => Compacted;
}

export interface CompactAsked {
  readonly agreed: AgreedSignIn;
  // That is due after it, if one is.
  readonly message: string | undefined;
  // Starts the agent. Nothing if it was let go of meanwhile.
  readonly start: () => Promise<AgentSession | undefined>;
}

interface Run {
  // Nothing if nobody asked for it.
  readonly asked: Asked | null;
  // By this command.
  stoppedBy?: string;
  // The process of its agent went away by itself.
  hasLost?: boolean;
  // What came of it, if that could not be written yet.
  outcome?: Compacted;
}

// In milliseconds. An agent that does not answer must not hold up a turn.
const patience = 2000;

type Asked = NonNullable<NonNullable<SessionState['afterTurn']>['compact']>;

const stopped = { how: 'stopped' } as const;
// By a function, as it changes while something is waited for.
const isStopped = ({ stoppedBy }: Run): boolean => stoppedBy !== undefined;

const textOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

// Compacts the context of a session between two turns (4-session-life, 3.9): if its size asks for that
// when a turn is due, or somebody asked for it. That it is under way is written first, as `doing`. All
// else of the state stays, so a fluxd that is gone leaves nothing to put right but that.
export class CompactStep {
  readonly #its: CompactStepParts;
  #run: Run | undefined;
  // Tried for this message, so it is not tried again before that one had its turn.
  #tried: string | undefined;
  // The last size that was asked for, and of which process.
  #asked: { readonly session: AgentSession | undefined; readonly size: Promise<void> } | undefined;
  // As the agent said last, and `Infinity` if it knows of no limit.
  #most: number | undefined;
  #isOver = false;

  constructor(its: CompactStepParts) {
    this.#its = its;
  }

  get isUnderWay(): boolean {
    return this.#run !== undefined;
  }

  // Somebody asked for it, and there is something that can be compacted.
  get isAsked(): boolean {
    const { afterTurn: waits, turn } = this.#its.log.state() ?? {};
    return (waits?.compact ?? null) !== null && (turn ?? null) !== null;
  }

  // `message`: the one that is to get a turn now.
  isDue(message: string | undefined): boolean {
    if (this.isAsked) return true;
    return message !== undefined && message !== this.#tried && this.#isTooMuch();
  }

  // Asks the agent how much it holds, after a turn. Not to be waited for.
  noteSize(): void {
    const { session } = this.#its.process;
    this.#asked = { session, size: this.#note() };
  }

  // Until that is known, but not for long. Never rejects.
  async measured(): Promise<void> {
    const { session, size } = this.#asked ?? {};
    if (!size || session !== this.#its.process.session) return;
    await this.#inTime(size);
  }

  // To be called only if it is due, and once who pays is known. Never rejects.
  async run({ agreed, message, start }: CompactAsked): Promise<void> {
    const { log, current, trouble } = this.#its;
    const run: Run = { asked: log.state()?.afterTurn?.compact ?? null };
    try {
      current.write(compactEntries.begin(log));
    } catch (error) {
      trouble(error);
      return;
    }
    this.#tried = message;
    this.#run = run;
    run.outcome = await this.#compact(run, { agreed, start });
    this.next();
  }

  // Writes what came of it, if that is known by now. While it is under way nothing else may begin.
  next(): void {
    const run = this.#run;
    // One that ended only because fluxd does is as after a crash.
    if (!run || this.#isOver) return;
    const { log, current, process, setting, trouble, over, end, afterCompact } = this.#its;
    if (!run.outcome) {
      const { agreed } = process;
      // Nobody waits for it, or who pays for it does not want to any more.
      if (log.isDeleted() || (agreed && !current.mayGoOn(agreed))) end();
      return;
    }
    try {
      const { drafts, isFull } = compactEntries.over(log, setting(), run.outcome);
      const { outcome } = run;
      const given = outcome.how === 'compacted' ? afterCompact.entries(outcome.size.size) : [];
      current.write([...drafts, ...given, ...compactEntries.result(run.stoppedBy)]);
      afterCompact.written();
      // Whatever has a full one try again is to do just that.
      if (isFull) this.#tried = undefined;
    } catch (error) {
      trouble(error);
      return;
    }
    this.#run = undefined;
    over();
  }

  // What it takes to stop it. The history stays as it was.
  stop(command: string): Step | undefined {
    const run = this.#run;
    if (!run || run.stoppedBy !== undefined || run.outcome) return undefined;
    return {
      entries: compactEntries.stopping(this.#its.log),
      after: () => {
        run.stoppedBy = command;
        // The agent ends its process itself if it does not stop in time.
        void Promise.allSettled([this.#its.process.session?.stop()]);
      },
    };
  }

  // The process went away, and nobody had asked for that.
  lost(): void {
    if (this.#run) this.#run.hasLost = true;
  }

  // The agent did it by itself inside a turn.
  heard(before: number, after: number): void {
    const { log, current, setting, afterCompact } = this.#its;
    if (current.turn) current.turn.hasCompacted = true;
    const size = { size: after, ...(this.#most !== undefined && { compactsAtMost: this.#most }) };
    current.write([
      ...compactEntries.inside(log, setting(), { before, size }),
      ...afterCompact.entries(after),
    ]);
    afterCompact.written();
  }

  // What a fluxd that is gone left open. Gives back whether it did.
  takeUp(): boolean {
    const { log, current } = this.#its;
    if (log.state()?.doing !== 'compact') return false;
    current.write([...compactEntries.cutShort(log), ...compactEntries.result(log.openStop())]);
    return true;
  }

  close(): void {
    this.#isOver = true;
  }

  async #compact(run: Run, { agreed, start }: Omit<CompactAsked, 'message'>): Promise<Compacted> {
    const { process, current } = this.#its;
    const { asked } = run;
    let hasBegun = false;
    try {
      const session = process.isFor(agreed) ? process.session : await start();
      if (!session)
        return isStopped(run) ? stopped : this.#its.notBegun(asked, run.hasLost === true);
      if (process.hasReadNothing) return { how: 'nothing', isAsked: asked !== null };
      // The log can be behind, as after a crash.
      const size = await this.#size();
      if (isStopped(run)) return stopped;
      if (!asked && !this.#isTooMuch(size)) return { how: 'nothing', isAsked: false, size };
      hasBegun = true;
      const result = await this.#ask(session, asked);
      if (result.ok) return await this.#sizeAfter(result);
      if (isStopped(run)) return stopped;
      if (result.isBusy !== true || !current.turn) return { how: 'failed', reason: result.reason };
      // The agent had opened a turn by itself. After that one it is due again.
      this.#tried = undefined;
      return { how: 'put-off', asked };
    } catch (error) {
      if (isStopped(run)) return stopped;
      // What keeps the agent from starting is said by the turn that is due.
      if (!asked && !hasBegun) return { how: 'nothing', isAsked: false };
      return { how: 'failed', reason: textOf(error) };
    }
  }

  async #ask(session: AgentSession, asked: Asked | null): Promise<CompactResult> {
    let isBusy: boolean | undefined;
    try {
      const result = await session.compact(compactEntries.words(asked?.keep ?? undefined));
      if (!result.ok) ({ isBusy } = result);
      return result;
    } finally {
      // It may have cost something also if nothing came of it, but not if it did not begin. What the
      // agent uses then is that of its own turn.
      if (isBusy !== true) await this.#its.current.compacted(session);
    }
  }

  async #sizeAfter(result: Extract<CompactResult, { ok: true }>): Promise<Compacted> {
    const { before, after: size } = result;
    return { how: 'compacted', before, size: (await this.#size()) ?? { size } };
  }

  // Of the process that runs. Nothing if it does not say so in time.
  async #size(): Promise<KnownSize | undefined> {
    let size: KnownSize | undefined;
    await this.#inTime(
      (async () => {
        size = await this.#its.process.contextSize();
      })(),
    );
    this.#most = size?.compactsAtMost ?? this.#most;
    return size;
  }

  async #inTime(doing: Promise<void>): Promise<void> {
    const limit = timeLimit(patience);
    await limit.holds(doing);
    limit.clear();
  }

  async #note(): Promise<void> {
    const { log, current, process, setting, giveUp } = this.#its;
    const size = await process.contextSize();
    if (!size) return;
    this.#most = size.compactsAtMost;
    try {
      const drafts = compactEntries.noted(log, setting(), size);
      if (drafts.length > 0) current.write(drafts);
    } catch (error) {
      giveUp(error);
    }
  }

  #isTooMuch(size?: KnownSize): boolean {
    const { log, isTooLarge } = this.#its;
    const setting = this.#its.setting();
    const state = log.state();
    const now = size?.size ?? state?.context ?? 0;
    if (setting === undefined || now === 0) return false;
    if (now >= compactPoint.at(state, setting, this.#most)) return true;
    // It was full, and somebody wants it tried again.
    if (now === state?.contextCompacted) {
      return compactPoint.after(state, setting, now, this.#most).isFull;
    }
    // Its old model makes it fit into the one that was chosen, unless it just tried.
    return isTooLarge() && now - (state?.contextCompacted ?? 0) >= compactPoint.leastRoom;
  }
}
