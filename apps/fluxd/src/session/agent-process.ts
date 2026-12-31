import { isDeepStrictEqual } from 'node:util';

import type {
  AgentEvent,
  AgentHistory,
  AgentSession,
  AgentStart,
  AgreedSignIn,
  ContextSize,
} from '../agent/agent.ts';
import { agentHistory } from './agent-history.ts';
import type { ChosenModel } from './chosen-model.ts';
import { hasEnded } from './has-ended.ts';
import { type LeftOpen, leftOpen } from './left-open.ts';
import type { SessionLog } from './session-log.ts';
import type { AgentHere, SessionParts } from './session-parts.ts';
import { startAgent } from './start-agent.ts';
import { toolCalls } from './tool-calls.ts';

// What an earlier process still says is known by this and left alone.
interface Run {
  // The id of the one it goes by.
  readonly history: string;
  readonly agreed: AgreedSignIn;
  session?: AgentSession;
  // It has read nothing yet, in no process of this session.
  hasReadNothing: boolean;
  // The messages it dropped unread. It takes none of them again.
  readonly dropped: Set<string>;
  isOutdated?: () => boolean;
  // The names of the tools of Flux that it was told of.
  tools: string;
}

export type KnownSize = ContextSize & Required<Pick<ContextSize, 'compactsAtMost'>>;

export interface StartedProcess {
  readonly session: AgentSession;
  // Its history of this session is gone.
  readonly isLost: boolean;
  // It has no history of this session, lost or not.
  readonly isNew: boolean;
  // The model and effort it was started with.
  readonly chosen: ChosenModel;
}

// What a process gets of the session it is started for.
export interface ProcessHooks {
  readonly hear: (event: AgentEvent) => void;
  // Whether a turn runs that is to go on, so that the agent may use the tools of Flux.
  readonly mayAsk: () => boolean;
  // Of the turn that runs, to be added to.
  readonly told: Parameters<typeof toolCalls>[3];
  // See `AgentStart`.
  readonly afterCompact: (most: number) => string | undefined;
  // The same. Only an agent that reports to somebody is started with it, as no session ever comes to do so later.
  readonly atEnd: () => string | undefined;
  // See `ToolPlace`.
  readonly report: Parameters<typeof toolCalls>[4];
  // It is about to be ended. Nothing if that need not wait. Never rejects.
  readonly leaving: (session: AgentSession) => Promise<void> | undefined;
}

// The one process that the agent of a session has at a time.
export class AgentProcess {
  readonly #parts: SessionParts;
  readonly #here: AgentHere;
  readonly #log: SessionLog;
  readonly #hooks: ProcessHooks;
  #run: Run | undefined;
  // Set for as long as a process is being ended.
  #ending: Promise<void> | undefined;
  // Whether the one before is gone for sure, so that its history says all.
  #isGone = true;
  // Whether nothing can run any more that an earlier process had started, or a fluxd that is gone.
  #isClear = false;
  // Why not, if it was tried.
  #notClear: unknown;
  // The history that a turn has ended in, so that an agent that goes by it cannot lack one.
  #written: string | undefined;

  constructor(parts: SessionParts, here: AgentHere, log: SessionLog, hooks: ProcessHooks) {
    this.#parts = parts;
    this.#here = here;
    this.#log = log;
    this.#hooks = hooks;
  }

  get #hasHistory(): boolean {
    return this.#written === agentHistory.idOf(this.#log);
  }

  set #hasHistory(has: boolean) {
    this.#written = has ? agentHistory.idOf(this.#log) : undefined;
  }

  // Whether the context was cleared since it was started, so that it is not to get another turn.
  get isCleared(): boolean {
    return this.#run !== undefined && this.#run.history !== agentHistory.idOf(this.#log);
  }

  get session(): AgentSession | undefined {
    return this.#run?.session;
  }

  // What it was started with. Nothing if none runs.
  get agreed(): AgreedSignIn | undefined {
    return this.#run?.agreed;
  }

  // Until the one before is gone. Nothing if none is being ended.
  get ending(): Promise<void> | undefined {
    return this.#ending;
  }

  // Whether it was started with this. What it may sign in with is settled at its start.
  isFor(agreed: AgreedSignIn): boolean {
    return isDeepStrictEqual(this.#run?.agreed, agreed);
  }

  // Whether another one is to be started in its place, as it compacts at another size than it should by
  // now, or as its session has got or lost a role since, and with it tools. Not while something runs that
  // would be ended with it: see `tellOfTools`.
  get isOutdated(): boolean {
    const hasWork = (this.#log.state()?.background ?? []).length > 0;
    if (hasWork || !this.#run?.session) return false;
    return this.#run.isOutdated?.() === true || this.#run.tools !== this.#toolsNow();
  }

  // Whether the next message is the first that the agent gets to know of this session.
  get hasReadNothing(): boolean {
    return this.#run?.hasReadNothing === true;
  }

  hasDropped(message: string): boolean {
    return this.#run?.dropped.has(message) === true;
  }

  // To be called before a turn is written. An earlier fluxd may have left word of one that ended in
  // the history: that turn, or the size of the context, which is noted only after one.
  expectHistory(): void {
    const state = this.#log.state();
    const how = agentHistory.lastTurn(state)?.how ?? '';
    const hadTurn = ['finished', 'stopped', 'out'].includes(how);
    this.#hasHistory ||= hadTurn || typeof state?.context === 'number';
  }

  // What a fluxd that is gone did not close. If an agent has read anything, its history is there.
  leftOpen(): LeftOpen {
    const left = leftOpen(this.#log);
    this.#hasHistory ||= left.hasHistory;
    return left;
  }

  // A turn has ended in it, so its history is there from now on.
  turnEnded(): void {
    this.#hasHistory = true;
  }

  // To be called after `tidyUp`, and rejects with its reason if that did not work.
  // Nothing if it was let go of meanwhile.
  async start(agreed: AgreedSignIn): Promise<StartedProcess | undefined> {
    // Not tried once more here, as who pays was looked at just now and that can take a while.
    if (!this.#isClear) throw this.#notClear;
    const run: Run = {
      history: agentHistory.idOf(this.#log),
      agreed,
      hasReadNothing: false,
      dropped: new Set(),
      tools: this.#toolsNow(),
    };
    this.#run = run;
    this.#isClear = false;
    const { process, isNew, hasReadNothing, chosen, isOutdated } = await startAgent(
      this.#parts,
      this.#here,
      this.#log,
      agreed,
      this.#hooksOf(run),
    ).catch((error: unknown) => {
      // None runs then, and the next try is to start one.
      if (this.#run === run) this.#run = undefined;
      throw error;
    });
    if (this.#run !== run) {
      await this.#leave(process);
      return undefined;
    }
    // The agent refuses a second one, so an earlier one is gone.
    this.#isGone = true;
    run.session = process;
    run.isOutdated = isOutdated;
    run.hasReadNothing = hasReadNothing;
    const isLost = isNew && this.#hasHistory;
    this.#hasHistory = !isNew;
    return { session: process, isLost, isNew, chosen };
  }

  // To be called right before a message that starts a turn, as that can name a tool. For a process that
  // could not be started anew. One that did not take it is told again at the next message.
  // Never rejects, and need not be waited for.
  async tellOfTools(): Promise<void> {
    const run = this.#run;
    const tools = this.#toolsNow();
    if (!run?.session?.toolsChanged || run.tools === tools) return;
    const [told] = await Promise.allSettled([run.session.toolsChanged()]);
    if (told.status === 'fulfilled') run.tools = tools;
  }

  #toolsNow(): string {
    const { list } = toolCalls(
      this.#parts,
      this.#log,
      () => false,
      () => ({ reports: new Set(), orders: new Set() }),
    );
    return list.map(({ name }) => name).join(' ');
  }

  // One that is let go of may still run for a while. It is not heard, and can do nothing here.
  #hooksOf(run: Run): Pick<AgentStart, 'onEvent' | 'tools' | 'afterCompact' | 'atEnd'> {
    const { hear, mayAsk, told, afterCompact, atEnd, report } = this.#hooks;
    const isGoing = (): boolean => this.#run === run && mayAsk();
    return {
      onEvent: (event) => {
        if (this.#run !== run) return;
        if (event.kind === 'message' && event.state === 'read') run.hasReadNothing = false;
        if (event.kind === 'message' && event.state === 'dropped') run.dropped.add(event.id);
        if (event.kind === 'exited') {
          this.#run = undefined;
          void this.tidyUp();
        }
        hear(event);
      },
      tools: toolCalls(this.#parts, this.#log, isGoing, told, report),
      afterCompact: (most) => (this.#run === run ? afterCompact(most) : undefined),
      ...(this.#log.isManaged() && {
        atEnd: () => (isGoing() ? atEnd() : undefined),
      }),
    };
  }

  // Nothing if it does not say, or is gone by then. One that does not know how large its model is runs
  // on one that has room for the size it was started with. So no limit is known, and one that was
  // found before, on another model, holds no more.
  async contextSize(): Promise<KnownSize | undefined> {
    const { session } = this;
    const [answer] = await Promise.allSettled([session?.contextSize()]);
    if (session !== this.session || answer.status === 'rejected') return undefined;
    const { compactsAtMost, ...size } = answer.value ?? { size: NaN, window: 0 };
    // One that is no count is no size, and the log would refuse it.
    if (!Number.isSafeInteger(size.size)) return undefined;
    const isKnown = compactsAtMost !== undefined && Number.isSafeInteger(compactsAtMost);
    return { ...size, compactsAtMost: isKnown ? compactsAtMost : Infinity };
  }

  // From here on, nothing it says counts. Resolves when it is gone, or when it cannot be waited for
  // any longer, and never rejects. Nothing if none runs and none is being ended.
  end(): Promise<void> | undefined {
    const session = this.#run?.session;
    this.#run = undefined;
    return session ? this.#leave(session) : this.#ending;
  }

  #leave(session: AgentSession): Promise<void> {
    return this.tidyUp(async () => {
      const leaving = this.#hooks.leaving(session);
      if (leaving) await leaving;
      this.#isGone = await hasEnded(session);
    });
  }

  // Ends what the process has left behind, or one of a fluxd that is gone. Never rejects.
  tidyUp(before?: () => Promise<void>): Promise<void> {
    const { promise, resolve } = Promise.withResolvers<void>();
    const tidy = async (): Promise<void> => {
      await before?.();
      try {
        await this.#clear();
      } catch (error) {
        this.#notClear = error;
      }
      if (this.#ending === promise) this.#ending = undefined;
      resolve();
    };
    this.#ending = promise;
    void tidy();
    return promise;
  }

  async #clear(): Promise<void> {
    if (this.#isClear) return;
    await this.#parts.endLeftovers(this.#log.session);
    this.#isClear = true;
  }

  // To be asked once the process is gone. Nothing if it has none, and need not have one yet. One
  // that cannot be looked at, or that should be there and is not, says nothing about any message
  // (4-session-life, 3.2). One of a process that may still run does not say what is unread.
  async history(): Promise<AgentHistory | undefined> {
    const place = { ...this.#parts.signIn(), session: agentHistory.idOf(this.#log) };
    try {
      await this.#clear();
      const history = await this.#here.agent.history(place);
      this.#hasHistory ||= (history?.read.size ?? 0) > 0;
      if (this.#isGone && (history || !this.#hasHistory)) return history;
      if (history) return { ...history, doubtful: true };
    } catch {
      // As with one that is gone.
    }
    return { read: new Set(), doubtful: true };
  }
}
