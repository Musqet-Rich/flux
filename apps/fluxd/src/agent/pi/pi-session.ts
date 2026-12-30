import type {
  AgentMessage,
  AgentOffers,
  AgentSession,
  AgentStart,
  CompactResult,
  ContextSize,
  ModelUsage,
} from '../agent.ts';
import { AgentGoneError } from '../agent-gone-error.ts';
import { AgentRefusedError } from '../agent-refused-error.ts';
import type { JsonProcess } from '../json-process.ts';
import { record } from '../record.ts';
import type { GivenMessages } from './given-messages.ts';
import { hashOf } from './hash-of.ts';
import { must } from './must.ts';
import type { PiAnswer } from './pi-requests.ts';
import { type PiWorks, piWorks } from './pi-works.ts';

type Message = Readonly<Record<string, unknown>>;

export interface PiSessionParts {
  readonly process: JsonProcess;
  // The ids of the messages its history held before it began.
  readonly read: ReadonlySet<string> | undefined;
  readonly given: GivenMessages;
  readonly emit: AgentStart['onEvent'];
  readonly log: (text: string) => void;
  readonly version?: string | undefined;
  readonly stopWithinMs: number;
  readonly start: Pick<AgentStart, 'session' | 'model' | 'effort' | 'tools'>;
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

const compacted = (answer: PiAnswer): CompactResult => {
  if (!answer.ok) return { ok: false, reason: answer.reason };
  const { tokensBefore: before, estimatedTokensAfter: after } = answer.data;
  return isCount(before) && isCount(after)
    ? { ok: true, before, after }
    : { ok: false, reason: 'it did not say how much is left' };
};

// One running Pi, as a session that keeps the promises of agent.ts.
export class PiSession implements AgentSession {
  readonly id: string;
  readonly #parts: PiSessionParts;
  readonly #works: PiWorks;
  readonly #exited = Promise.withResolvers<void>();
  // Resolves when the process is gone.
  readonly gone = this.#exited.promise;
  // Set once fluxd ends the process. From then on nothing it says counts.
  #ending: { readonly how: 'ended' | 'died'; readonly reason: string } | undefined;
  #gone = false;

  constructor(parts: PiSessionParts) {
    this.id = parts.start.session;
    this.#parts = parts;
    this.#works = piWorks(parts);
    void parts.process.gone.then((reason) => {
      this.#exit(reason);
      return reason;
    });
  }

  get offers(): AgentOffers {
    return { version: this.#parts.version, ...this.#works.choice.offers };
  }

  // Resolves when Pi is ready for a message.
  async ready(): Promise<void> {
    const { given, start } = this.#parts;
    const before = given.all().findLast((line) => line.line === 'own');
    const own = await this.#works.choice.begin(start, before);
    if (!before && own.model !== '') given.add(own);
  }

  // Takes every message of the process, in order.
  hear(message: Message): void {
    const { type } = message;
    if (type === 'response') this.#works.requests.answered(message);
    if (type === 'response' || this.#ending) return;
    if (type === 'extension_ui_request') void this.#works.asked(message);
    else this.#works.stream.hear(message);
  }

  send({ id, text }: AgentMessage): 'given' | 'repeat' {
    this.#mustLive();
    const { messages, queue } = this.#works;
    const state = messages.get(id)?.state;
    if ((state !== undefined && state !== 'dropped') || this.#parts.read?.has(id) === true) {
      return 'repeat';
    }
    // First of all, as what is not written down could be given twice after a crash.
    this.#parts.given.add({ line: 'given', id, hash: hashOf(text) });
    messages.add(id, text);
    this.#parts.emit({ kind: 'message', id, state: 'waiting' });
    // It fails only with the process, and `exited` says that.
    queue.give(id).catch(() => {});
    return 'given';
  }

  cancel(messageId: string): Promise<boolean> {
    return this.#call(() => this.#works.queue.takeBack(messageId));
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

  // It asks for no permission.
  answer(): void {
    this.#mustLive();
  }

  setModel(model: string): Promise<'set' | 'too-large'> {
    return this.#call(() =>
      this.#works.choice.setModel(model, async () => (await this.contextSize()).size),
    );
  }

  setEffort(effort: string | null): Promise<void> {
    return this.#call(() => this.#works.choice.setEffort(effort));
  }

  // Pi would end a turn for it.
  async compact(keep: string): Promise<CompactResult> {
    this.#mustLive();
    const { messages, queue, requests, stream } = this.#works;
    if (stream.turn || stream.compacting || messages.unread().length > 0) {
      return { ok: false, reason: 'a turn is running', isBusy: true };
    }
    const more = keep === '' ? {} : { customInstructions: keep };
    return queue.inTurn(() => requests.ask('compact', more, compacted));
  }

  contextSize(): Promise<ContextSize> {
    return this.#works.requests.ask('get_session_stats', {}, (answer) => {
      const { tokens, contextWindow: window } = record(must(answer)['contextUsage']);
      // Until its first answer after a compaction it only has what it guessed then.
      const size = tokens ?? this.#works.stream.sizeAfter;
      if (!isCount(size) || !isCount(window)) throw new AgentRefusedError('no size given');
      return { size, window };
    });
  }

  takeUsage(): Promise<readonly ModelUsage[]> {
    return this.#call(() => Promise.resolve(this.#works.stream.usage.take()));
  }

  // It has no work that goes on beside its turns.
  stopBackground(): Promise<void> {
    return this.#call(() => Promise.resolve());
  }

  end(): Promise<void> {
    return this.#endAs('ended', 'asked to end');
  }

  #mustLive(): void {
    if (this.#gone) throw new AgentGoneError();
  }

  // Once the process is gone it rejects instead of throwing.
  #call<T>(work: () => Promise<T>): Promise<T> {
    return this.#gone ? Promise.reject(new AgentGoneError()) : work();
  }

  async #endAs(how: 'ended' | 'died', reason: string): Promise<void> {
    if (this.#gone) return;
    this.#ending ??= { how, reason };
    await this.#parts.process.end();
    await this.#exited.promise;
  }

  async #stopTurn(): Promise<void> {
    const { queue, requests, stream } = this.#works;
    const abort = (): Promise<unknown> => requests.ask('abort', {}, () => {});
    const cleared = queue.clear(abort);
    // A message that Pi does not take while it compacts holds up the queue until that is over.
    if (stream.compacting) await abort();
    await cleared;
    const { turn } = stream;
    if (!turn) return;
    // It answers once the turn is over. Whatever it says, only that end counts.
    await Promise.allSettled([abort()]);
    await turn.over.promise;
  }

  #exit(reason: string): void {
    this.#gone = true;
    this.#works.stream.gone();
    this.#parts.emit({ kind: 'exited', ...(this.#ending ?? { how: 'died', reason }) });
    this.#works.requests.fail();
    this.#exited.resolve();
  }
}
