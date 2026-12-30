import { randomUUID } from 'node:crypto';

import type {
  AgentEvent,
  AgentMessage,
  AgentOffers,
  AgentSession,
  AgentStart,
  CompactResult,
  ContextSize,
  ModelUsage,
  PermissionAnswer,
} from '../agent.ts';
import { AgentGoneError } from '../agent-gone-error.ts';
import { AgentRefusedError } from '../agent-refused-error.ts';
import { claudeCompaction, type CompactMargin } from './claude-compaction.ts';
import type { JsonProcess } from '../json-process.ts';
import { type ClaudeQuestions, claudeQuestions } from './claude-questions.ts';
import { ClaudeStream } from './claude-stream.ts';
import { type ControlRequests, controlRequests } from './control-requests.ts';
import { undocumented } from './undocumented.ts';

type Message = Readonly<Record<string, unknown>>;

export interface ClaudeSessionParts {
  readonly id: string;
  readonly process: JsonProcess;
  // The ids of the messages its history held before it began. Undefined for a new session.
  readonly read: ReadonlySet<string> | undefined;
  // See `agreedSource`.
  readonly agreed: (source: unknown) => boolean;
  readonly emit: (event: AgentEvent) => void;
  readonly log: (text: string) => void;
  readonly stopWithinMs: number;
  // What it was started with.
  readonly start: Pick<AgentStart, 'model' | 'tools' | 'afterCompact' | 'atEnd'>;
  // The window that Flux set. It hides a larger one of the model.
  readonly givenWindow: number | undefined;
  readonly margin: CompactMargin;
}

const { requests } = undocumented;
const nothing = (): void => {};

// One running Claude process, as a session that keeps the promises of agent.ts.
export class ClaudeSession implements AgentSession {
  readonly id: string;
  readonly #parts: ClaudeSessionParts;
  readonly #emit: (event: AgentEvent) => void;
  readonly #control: ControlRequests;
  readonly #questions: ClaudeQuestions;
  readonly #stream: ClaudeStream;
  readonly #exited = Promise.withResolvers<void>();
  // Resolves when the process is gone.
  readonly gone = this.#exited.promise;
  // Set once fluxd ends the process. From then on nothing it says counts.
  #ending: { readonly how: 'ended' | 'died'; readonly reason: string } | undefined;
  #gone = false;
  #model: string;
  // Of the models that were too small for it.
  readonly #windows = new Map<string, number>();
  offers: AgentOffers = { models: [] };

  constructor(parts: ClaudeSessionParts) {
    const { id, process, agreed, emit, log } = parts;
    this.id = id;
    this.#parts = parts;
    this.#emit = emit;
    this.#model = parts.start.model;
    this.#control = controlRequests(process.write);
    this.#questions = claudeQuestions(process.write, emit, parts.start, log);
    this.#stream = new ClaudeStream({
      id,
      resumed: parts.read !== undefined,
      agreed,
      emit: (event) => {
        this.#questions.seen(event);
        emit(event);
      },
      log,
      // Also drops what is unread, which would open the next turn with that sign-in.
      otherSignIn: () => {
        void this.stop();
      },
      // Its history would be looked for under the wrong id, and messages given twice.
      lost: () => {
        void this.#endAs('died', 'it went on as another session');
      },
    });
    void process.gone.then((reason) => {
      this.#exit(reason);
      return reason;
    });
  }

  // Resolves when Claude is ready for a message. `settingsRead`: see `StartedClaude`.
  async ready(settingsRead: () => Promise<void>): Promise<void> {
    await this.#control.ask(requests.initialize(this.#questions.hooks), (answer) => {
      this.offers = undocumented.offersIn(answer);
    });
    await settingsRead();
    // A resumed session goes on with the totals of its last process.
    await this.#control.ask(requests.usage(), (answer) => {
      this.#stream.meter.take(undocumented.totalsIn(answer));
    });
  }

  // Takes every message of the process, in order.
  hear(message: Message): void {
    const { type } = message;
    if (type === 'control_response') this.#control.answered(message);
    if (type === 'control_response' || this.#ending) return;
    if (type === 'control_request') this.#questions.asked(message);
    else if (type === 'control_cancel_request') this.#questions.dropped(message);
    else this.#stream.hear(message);
  }

  send({ id, text, pictures }: AgentMessage): 'given' | 'repeat' | 'resume-first' {
    this.#mustLive();
    const known = this.#stream.messages.get(id);
    // Claude keeps the id of what it dropped, and would only say this one back.
    if (known === 'dropped') return 'resume-first';
    if (known || this.#parts.read?.has(id) === true) return 'repeat';
    this.#stream.messages.set(id, 'waiting');
    this.#parts.process.write(undocumented.userMessage(id, text, pictures));
    this.#emit({ kind: 'message', id, state: 'waiting' });
    return 'given';
  }

  cancel(messageId: string): Promise<boolean> {
    return this.#control.ask(requests.cancel(messageId), ({ cancelled }) => {
      if (typeof cancelled !== 'boolean')
        throw new AgentRefusedError('no word on what was dropped');
      if (!cancelled) return false;
      this.#stream.drop(messageId);
      return true;
    });
  }

  async stop(): Promise<void> {
    this.#mustLive();
    const late = setTimeout(() => {
      void this.#endAs('died', 'it did not stop');
    }, this.#parts.stopWithinMs);
    try {
      await Promise.race([this.#stopTurn(), this.#exited.promise]);
    } finally {
      clearTimeout(late);
    }
  }

  answer(questionId: string, answer: PermissionAnswer): void {
    this.#mustLive();
    this.#questions.answer(questionId, answer);
  }

  // Only once it has the model does it say how large its window is. Asking takes some milliseconds,
  // and a request that it sends in between fails at worst as one that is too long. Each change leaves
  // a few words in its history, so one that was too small is not tried again before it can fit.
  async setModel(model: string): Promise<'set' | 'too-large'> {
    const known = this.#windows.get(model);
    if (
      known !== undefined &&
      (await this.contextSize()).size > known - this.#parts.margin.below()
    ) {
      return 'too-large';
    }
    await this.#control.ask(requests.setModel(model), nothing);
    const { size, window } = await this.#sizeIfKnown();
    if (size <= window - this.#parts.margin.below() || window === this.#parts.givenWindow) {
      this.#model = model;
      return 'set';
    }
    this.#windows.set(model, window);
    await this.#control.ask(requests.setModel(this.#model), nothing);
    return 'too-large';
  }

  // It has the model by now, so not to know how large it is does not make the change a failed one.
  async #sizeIfKnown(): Promise<Pick<ContextSize, 'size' | 'window'>> {
    try {
      return await this.contextSize();
    } catch (error) {
      if (error instanceof AgentRefusedError) return { size: 0, window: Infinity };
      throw error;
    }
  }

  setEffort(effort: string | null): Promise<void> {
    return this.#control.ask(requests.setEffort(effort), nothing);
  }

  async compact(keep: string): Promise<CompactResult> {
    this.#mustLive();
    if (this.#stream.turn || this.#stream.unread().length > 0) {
      return { ok: false, reason: 'a turn is running', isBusy: true };
    }
    const compaction = claudeCompaction(randomUUID());
    this.#stream.compaction = compaction;
    const text = `/compact ${keep}`.trim();
    this.#parts.process.write(undocumented.userMessage(compaction.id, text));
    return compaction.result;
  }

  contextSize(): Promise<ContextSize> {
    return this.#control.ask(requests.contextSize(), (answer) => {
      const { totalTokens: size, isAutoCompactEnabled, autoCompactThreshold, model } = answer;
      // `maxTokens` is the size Flux itself set, so the model's own window is better.
      // It says which one it has by now, and the stream only which one the last turn began with.
      const now = typeof model === 'string' ? model : this.#stream.model;
      const { maxTokens } = answer;
      const own = this.#stream.meter.windowOf(now);
      const window = own ?? maxTokens;
      if (typeof size !== 'number' || typeof window !== 'number') {
        throw new AgentRefusedError('no size given');
      }
      if (isAutoCompactEnabled === true) {
        this.#parts.margin.learn(maxTokens, autoCompactThreshold);
      }
      const isKnown = own !== undefined || window !== this.#parts.givenWindow;
      return {
        size,
        window,
        ...(isAutoCompactEnabled === true &&
          typeof autoCompactThreshold === 'number' && { compactsAt: autoCompactThreshold }),
        ...(isKnown && { compactsAtMost: Math.max(0, window - this.#parts.margin.below()) }),
      };
    });
  }

  takeUsage(): Promise<readonly ModelUsage[]> {
    return this.#control.ask(requests.usage(), (answer) => {
      const totals = undocumented.totalsIn(answer);
      if (totals === undefined) throw new AgentRefusedError('no usage given');
      return this.#stream.meter.take(totals);
    });
  }

  stopBackground(workId: string): Promise<void> {
    return this.#control.ask(requests.stopBackground(workId), nothing);
  }

  toolsChanged(): Promise<void> {
    return this.#control.ask(requests.toolsChanged(), nothing);
  }

  end(): Promise<void> {
    return this.#endAs('ended', 'asked to end');
  }

  #mustLive(): void {
    if (this.#gone) throw new AgentGoneError();
  }

  async #endAs(how: 'ended' | 'died', reason: string): Promise<void> {
    if (this.#gone) return;
    this.#ending ??= { how, reason };
    await this.#parts.process.end();
    await this.#exited.promise;
  }

  async #stopTurn(): Promise<void> {
    const unread = this.#stream.unread();
    // One that was read meanwhile is not dropped, and is part of the turn that is ended next.
    await Promise.allSettled(unread.map((id) => this.cancel(id)));
    const turn = this.#stream.turnWith(unread);
    if (!turn) return;
    turn.stopping = true;
    // Whatever it answers, only the end of the turn counts.
    await Promise.allSettled([this.#control.ask(requests.interrupt(), nothing)]);
    await turn.over.promise;
  }

  #exit(reason: string): void {
    this.#gone = true;
    this.#stream.turn = undefined;
    this.#emit({ kind: 'exited', ...(this.#ending ?? { how: 'died', reason }) });
    this.#control.fail();
    this.#stream.compaction?.fail(new AgentGoneError());
    this.#exited.resolve();
  }
}
