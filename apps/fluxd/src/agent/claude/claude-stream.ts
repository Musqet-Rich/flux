import type { AgentEvent } from '../agent.ts';
import type { ClaudeCompaction } from './claude-compaction.ts';
import { type ClaudeTurn, claudeTurn } from './claude-turn.ts';
import { list } from '../list.ts';
import { messageEvents } from './message-events.ts';
import { record } from '../record.ts';
import { turnEnd } from './turn-end.ts';
import { undocumented } from './undocumented.ts';
import { unknownKinds } from '../unknown-kinds.ts';
import { type UsageMeter, usageMeter } from './usage-meter.ts';

type Message = Readonly<Record<string, unknown>>;

export interface ClaudeStreamParts {
  // The id of the session.
  readonly id: string;
  readonly resumed: boolean;
  // See `agreedSource`.
  readonly agreed: (source: unknown) => boolean;
  readonly emit: (event: AgentEvent) => void;
  readonly log: (text: string) => void;
  // The open turn uses another sign-in than was agreed to, and has to be stopped.
  readonly otherSignIn: () => void;
  // Claude went on as another session than this one.
  readonly lost: () => void;
}

// Known, and of no use here: the list of background work tells all of it, and the end of a turn
// tells why retries failed. The hooks that it tells of are the person's own, and what one says to
// Claude reaches it without Flux. Its notices are for somebody at a terminal, and so is what it says
// of its own screen. How much Claude has thought so far is a guess, and `usage` has the count that is
// paid.
const ignored = new Set([
  'tool_progress',
  'conversation_reset',
  'keep_alive',
  'system:task_started',
  'system:task_updated',
  'system:task_progress',
  'system:task_notification',
  'system:api_retry',
  'system:hook_started',
  'system:hook_response',
  'system:thinking_tokens',
  'system:notification',
  'system:informational',
  'system:ui_invalidate',
]);

// What it calls the two sorts of work that go on in the background.
const sorts: ReadonlyMap<string, 'agent' | 'command'> = new Map([
  ['local_agent', 'agent'],
  ['local_bash', 'command'],
]);

// What Claude is doing, as far as its messages tell, and the events that follow from them.
export class ClaudeStream {
  readonly #parts: ClaudeStreamParts;
  readonly #unknown: (kind: unknown) => void;
  readonly meter: UsageMeter;
  // The messages given to this process.
  readonly messages = new Map<string, 'waiting' | 'read' | 'dropped'>();
  turn: ClaudeTurn | undefined;
  compaction: ClaudeCompaction | undefined;
  model = '';
  // Of the open turn, as its answers give it.
  #answering: string | undefined;

  constructor(parts: ClaudeStreamParts) {
    this.#parts = parts;
    this.meter = usageMeter(parts.resumed);
    this.#unknown = unknownKinds(parts.log);
  }

  // A compaction asked for counts as well.
  unread(): readonly string[] {
    const waiting = [...this.messages].filter(([, state]) => state === 'waiting');
    return [...waiting.map(([id]) => id), ...(this.compaction ? [this.compaction.id] : [])];
  }

  // The turn that is open, or that is about to be: Claude would not drop one of these messages,
  // so it has taken it, and has yet to say so.
  turnWith(ids: readonly string[]): ClaudeTurn | undefined {
    const taken = this.unread().filter((id) => ids.includes(id));
    if (taken.length > 0)
      this.turn ??= claudeTurn(this.#parts.emit, !this.messages.has(taken[0] ?? ''));
    return this.turn;
  }

  // Takes every message that is not about a request, in order.
  hear(message: Message): void {
    switch (message['type']) {
      case 'command_lifecycle':
        this.#moved(message);
        return;
      case 'system':
        this.#system(message);
        return;
      case 'rate_limit_event': {
        this.#limited(message['rate_limit_info']);
        return;
      }
      case 'assistant':
      case 'user':
      case 'stream_event':
        this.#content(message);
        return;
      case 'result':
        this.#ended(message);
        return;
      default:
        if (!ignored.has(String(message['type']))) this.#unknown(message['type']);
    }
  }

  #limited(limit: unknown): void {
    const used = undocumented.usedIn(record(limit));
    if (used) this.#parts.emit({ kind: 'account-used', ...used });
    const { status, overageStatus: extra } = record(limit);
    if (!this.turn || status !== 'rejected') return;
    // Extra usage that is paid for goes on where the limit ends, until it is used up as well.
    this.turn.limit = String(extra).startsWith('allowed') ? undefined : limit;
  }

  #moved(message: Message): void {
    const { id, state } = undocumented.lifecycle(message);
    if (typeof id !== 'string') return;
    if (state === 'started') this.#read(id);
    if (state === 'completed') this.#completed(id);
    if (state === 'cancelled') this.drop(id);
  }

  #read(id: string): void {
    if (id === this.compaction?.id) this.turn ??= claudeTurn(this.#parts.emit, true);
    if (this.messages.get(id) !== 'waiting') return;
    this.messages.set(id, 'read');
    this.turn ??= claudeTurn(this.#parts.emit);
    this.turn.read(id);
  }

  // Said last, and mostly after the end of its turn. It must have been read, even if nothing said
  // so before, but no turn begins with it.
  #completed(id: string): void {
    if (this.turn) this.#read(id);
    if (this.messages.get(id) !== 'waiting') return;
    this.messages.set(id, 'read');
    this.#parts.emit({ kind: 'message', id, state: 'read' });
  }

  drop(id: string): void {
    // One whose turn is open is over only when that is.
    if (id === this.compaction?.id && this.turn?.compacting !== true) {
      this.#compacted('it was stopped');
    }
    if (this.messages.get(id) !== 'waiting') return;
    this.messages.set(id, 'dropped');
    this.#parts.emit({ kind: 'message', id, state: 'dropped' });
  }

  #compacted(reason: unknown): void {
    this.compaction?.finish(reason);
    this.compaction = undefined;
  }

  #system(message: Message): void {
    const kind = `system:${String(message['subtype'])}`;
    switch (message['subtype']) {
      case 'init':
        this.#opened(message);
        return;
      case 'model_fallback':
        this.#uses(message['fallback_model']);
        return;
      case 'status':
        this.compaction?.hear(message);
        return;
      case 'compact_boundary': {
        this.compaction?.hear(message);
        const sizes = undocumented.compacted(message);
        if (sizes) this.#parts.emit({ kind: 'compacted', ...sizes });
        return;
      }
      case 'code_change_published': {
        const published = undocumented.published(message);
        if (published) this.#parts.emit({ kind: 'published', ...published });
        return;
      }
      case 'background_tasks_changed':
        this.#background(message);
        return;
      default:
        if (!ignored.has(kind)) this.#unknown(kind);
    }
  }

  #opened(message: Message): void {
    if (message['session_id'] !== this.#parts.id) {
      // Its history would be looked for under the wrong id, and messages given twice.
      this.#parts.lost();
      return;
    }
    this.turn ??= claudeTurn(this.#parts.emit);
    if (!this.#parts.agreed(message['apiKeySource'])) this.turn.otherSignIn = true;
    this.turn.announce();
    this.#uses(message['model']);
    if (this.turn.otherSignIn) this.#parts.otherSignIn();
  }

  #uses(model: unknown): void {
    if (typeof model !== 'string' || model === this.model) return;
    this.model = model;
    this.#parts.emit({ kind: 'model', model });
  }

  #background(message: Message): void {
    const work = list(message['tasks']).flatMap((task) => {
      const { task_id: id, task_type: type, description } = record(task);
      if (typeof id !== 'string') return [];
      const sort = typeof type === 'string' ? sorts.get(type) : undefined;
      return [
        {
          id,
          description: typeof description === 'string' ? description : id,
          ...(sort !== undefined && { sort }),
        },
      ];
    });
    this.#parts.emit({ kind: 'background', work });
  }

  #content(message: Message): void {
    const events = messageEvents(message);
    this.turn?.note(message, events);
    this.#answers(message);
    // A subagent in the background goes on between turns, and also during a compaction.
    const shown = events.filter((event) => this.turn?.hidden !== true || 'within' in event);
    for (const event of shown) this.#parts.emit(event);
  }

  // What a subagent uses is its own matter, and what Claude Code itself wrote is of no model.
  #answers({ type, parent_tool_use_id: parent, message }: Message): void {
    const { model } = record(message);
    if (type !== 'assistant' || typeof parent === 'string' || this.turn?.hidden !== false) return;
    if (typeof model !== 'string' || model === '' || model === '<synthetic>') return;
    if (model === this.#answering) return;
    this.#answering = model;
    this.#parts.emit({ kind: 'answering', model });
  }

  #ended(result: Message): void {
    const answered = undocumented.answeredBy(result);
    for (const id of answered) if (typeof id === 'string') this.#read(id);
    const turn = this.turn ?? claudeTurn(this.#parts.emit);
    this.turn = undefined;
    this.#answering = undefined;
    const end = turnEnd(result, turn);
    if (turn.compacting || answered.includes(this.compaction?.id))
      this.#compacted('reason' in end ? end.reason : result['result']);
    if (!turn.hidden) {
      turn.announce();
      this.#parts.emit({
        kind: 'turn-ended',
        answered: turn.answered,
        usage: this.meter.take(result['modelUsage']),
        ...turn.facts(),
        ...(undocumented.askedNoModel(result) && { isOwnOrder: true }),
        ...end,
      });
    }
    turn.over.resolve();
  }
}
