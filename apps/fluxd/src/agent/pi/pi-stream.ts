import type { AgentEvent } from '../agent.ts';
import { list } from '../list.ts';
import { record } from '../record.ts';
import { unknownKinds } from '../unknown-kinds.ts';
import type { PiMessages } from './pi-messages.ts';
import type { PiNotes } from './pi-notes.ts';
import type { PiAnswer } from './pi-requests.ts';
import { piText } from './pi-text.ts';
import { type PiTurn, piTurn } from './pi-turn.ts';
import { type PiUsage, piUsage } from './pi-usage.ts';

type Message = Readonly<Record<string, unknown>>;

export interface PiStreamParts {
  readonly messages: PiMessages;
  readonly emit: (event: AgentEvent) => void;
  readonly log: (text: string) => void;
  readonly notes: PiNotes;
}

// Known, and of no use here. A turn of Pi's own is one request, and all that a message leads to is
// over with `agent_settled`, its own tries again included.
const ignored = new Set([
  'turn_start',
  'turn_end',
  'agent_end',
  'message_start',
  'tool_execution_update',
  'auto_retry_start',
  'auto_retry_end',
  'summarization_retry_scheduled',
  'summarization_retry_attempt_start',
  'summarization_retry_finished',
  'entry_appended',
  'session_info_changed',
]);

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

// What Pi is doing, as far as it tells, and the events that follow from that.
export class PiStream {
  readonly #parts: PiStreamParts;
  readonly #unknown: (kind: unknown) => void;
  readonly usage: PiUsage = piUsage();
  turn: PiTurn | undefined;
  model = '';
  // How hard it thinks by now.
  level = '';
  // While it compacts, for whatever reason, it takes no message.
  compacting: PromiseWithResolvers<void> | undefined;
  // The size of the context since it was compacted, until an answer tells it better.
  sizeAfter: number | undefined;
  // The message that the open turn began with, until Pi says that it reads it.
  #first: string | undefined;
  #queue: readonly unknown[] = [];

  constructor(parts: PiStreamParts) {
    this.#parts = parts;
    this.#unknown = unknownKinds(parts.log);
  }

  // Takes what Pi answers to a message. True if it is to be sent once more, after the compaction.
  answered(id: string, answer: PiAnswer): boolean {
    const message = this.#parts.messages.get(id);
    if (!message) return false;
    if (!answer.ok && this.compacting) {
      message.state = 'held';
      return true;
    }
    const how = answer.ok ? answer.data['disposition'] : undefined;
    if (how === 'queued') {
      message.state = 'queued';
      // It has just told of its queue, in which this one is the last.
      const words = this.#queue.at(-1);
      if (typeof words === 'string') message.words = words;
    } else if (how === 'started') {
      this.turn ??= this.#opened('message');
      this.#first = id;
    } else {
      this.#through(id, answer.ok ? undefined : answer.reason);
    }
    return false;
  }

  drop(id: string): void {
    const message = this.#parts.messages.get(id);
    if (!message) return;
    message.state = 'dropped';
    this.#parts.notes.dropped(id);
    this.#parts.emit({ kind: 'message', id, state: 'dropped' });
  }

  uses(model: string): void {
    if (model === this.model) return;
    this.model = model;
    this.#parts.emit({ kind: 'model', model });
  }

  // Takes every message that is no answer and no question, in order.
  hear(message: Message): void {
    switch (message['type']) {
      case 'agent_start':
        this.turn ??= this.#opened('agent');
        return;
      case 'message_update': {
        const { type, delta } = record(message['assistantMessageEvent']);
        if (type === 'text_delta' && typeof delta === 'string') {
          this.#parts.emit({ kind: 'text-part', text: delta });
        }
        return;
      }
      case 'message_end':
        this.#said(record(message['message']));
        return;
      case 'tool_execution_start':
      case 'tool_execution_end':
        this.#tool(message);
        return;
      case 'queue_update':
        this.#queue = list(message['steering']);
        return;
      case 'thinking_level_changed':
        this.level = String(message['level']);
        return;
      case 'compaction_start':
        this.compacting ??= Promise.withResolvers();
        return;
      case 'compaction_end':
        this.#compacted(record(message['result']));
        return;
      case 'agent_settled':
        this.#settled(message['aborted'] === true);
        return;
      default:
        if (!ignored.has(String(message['type']))) this.#unknown(message['type']);
    }
  }

  // The process is gone, and with it whatever anybody waits for here.
  gone(): void {
    this.turn = undefined;
    this.compacting?.resolve();
  }

  #opened(by: 'message' | 'agent'): PiTurn {
    this.#parts.emit({ kind: 'turn-opened', by });
    return piTurn.begin();
  }

  #read(id: string): void {
    const message = this.#parts.messages.get(id);
    if (message) message.state = 'read';
    this.turn?.answered.push(id);
    this.#parts.emit({ kind: 'message', id, state: 'read' });
  }

  // It is over without a run: a command of an extension did it, or Pi did not take it.
  #through(id: string, failure: string | undefined): void {
    this.#parts.notes.done(id);
    const isOwn = !this.turn;
    this.turn ??= this.#opened('message');
    this.#read(id);
    if (isOwn) {
      this.turn.failure = failure;
      this.#settled(false);
    } else if (failure !== undefined) {
      // What runs goes on, and nobody would hear of it otherwise.
      this.#parts.emit({ kind: 'text', text: failure });
    }
  }

  #said(message: Message): void {
    if (message['role'] === 'user') this.#heard(message);
    if (message['role'] === 'assistant') this.#answer(message);
  }

  #heard({ content, timestamp: at }: Message): void {
    const words = piText(content);
    const id = this.#first ?? this.#parts.messages.taken(words)?.id;
    this.#first = undefined;
    this.#parts.notes.read(id, words, at);
    if (id !== undefined) this.#read(id);
  }

  #answer({ provider, model: name, content, usage, stopReason, errorMessage }: Message): void {
    const model = `${String(provider)}/${String(name)}`;
    this.usage.add(model, usage);
    const hasFailed = stopReason === 'error';
    if (this.turn) {
      const reason = typeof errorMessage === 'string' ? errorMessage : 'it gave no reason';
      this.turn.failure = hasFailed ? reason : undefined;
    }
    if (hasFailed || stopReason === 'aborted') return;
    this.sizeAfter = undefined;
    this.uses(model);
    if (this.turn && this.turn.answering !== model) {
      this.turn.answering = model;
      this.#parts.emit({ kind: 'answering', model });
    }
    for (const piece of list(content)) {
      const text = piText([piece]);
      if (text !== '') this.#parts.emit({ kind: 'text', text });
    }
  }

  #tool({ type, toolCallId, toolName, args, result, isError }: Message): void {
    const id = String(toolCallId);
    const event: AgentEvent =
      type === 'tool_execution_start'
        ? { kind: 'tool-started', id, tool: String(toolName), input: args }
        : {
            kind: 'tool-ended',
            id,
            output: piText(record(result)['content']),
            failed: isError === true,
          };
    this.turn?.note(event);
    this.#parts.emit(event);
  }

  #compacted({ tokensBefore: before, estimatedTokensAfter: after, usage }: Message): void {
    this.usage.add(this.model, usage);
    if (isCount(before) && isCount(after)) {
      this.sizeAfter = after;
      this.#parts.emit({ kind: 'compacted', before, after });
    }
    this.compacting?.resolve();
    this.compacting = undefined;
  }

  #settled(aborted: boolean): void {
    // One that Pi took and gave up before it said so is part of this turn all the same.
    if (this.#first !== undefined) this.#read(this.#first);
    this.#first = undefined;
    const { turn } = this;
    this.turn = undefined;
    if (!turn) return;
    this.#parts.emit({
      kind: 'turn-ended',
      answered: turn.answered,
      usage: this.usage.take(),
      files: turn.files(),
      ...piTurn.endOf(turn, aborted),
    });
    turn.over.resolve();
  }
}
