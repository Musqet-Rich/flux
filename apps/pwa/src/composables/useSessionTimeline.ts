import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import type { ComputedRef, Ref } from 'vue';
import { computed, ref } from 'vue';

import type { DraftOffer, HeldState } from '../store/held-writes.ts';
import { heldWrites } from '../store/held-writes.ts';
import type { LogFold } from '../store/log-fold.ts';
import type { PendingComment } from '../store/pending-comments.ts';
import { pendingComments } from '../store/pending-comments.ts';
import type { SessionTask } from '../store/session-tasks.ts';
import { sessionTasks } from '../store/session-tasks.ts';
import type { BoxTurns } from './useBoxTurns.ts';
import { useBoxTurns } from './useBoxTurns.ts';
import { useLogFold } from './useLogFold.ts';
import type { MessageReply } from './useMessageReply.ts';
import { useMessageReply } from './useMessageReply.ts';
import type { Chat, ChatLog, Older, RowWindow } from './useRowWindow.ts';
import { useRowWindow } from './useRowWindow.ts';

// What the session screen derives from its log: the subagent tasks and the strip's cut of
// them (the current ones, plus the open chat's own row so Back has somewhere to be), which chat
// is open (`main`, or a task's Agent call id), and that chat's rows.
// Main shows top-level rows only; a subagent's chat shows the rows whose `parent` is its call.
// Everything here is a fold over the log (store/log-fold, useLogFold): the chats' rows, the
// tasks and the compact flag are each kept up an event at a time, so an incoming event costs a
// step per fold and a copy of the window; only the tasks are walked again when one of them
// changes, and a session runs tens, not thousands. The rows come from the stretch of the log in
// memory (useRowWindow), everything told of the whole log from its facts. The reply state
// (useMessageReply) rides along so the screen has one object for what its log means.

// Agent lines Flux does not read (`raw`), rate-limit changes and `files.changed` stay in the log
// for the ask, comment, sync and Changes logic, but they are noise on a phone: hooks and streaming
// envelopes would put half a dozen bare rows around every reply, a subagent repeats `files.changed`
// on every write, and the status bar and Changes button already carry what they say.
// `task.progress` only feeds the agents strip, `agent.spec` the toolbar's chip. `turn.started` is
// who a turn is for (ADR 0042 § 4), a record for routing; the `Agent running` row already marks it.
const hiddenTypes = new Set([
  'raw',
  'rate_limit',
  'files.changed',
  'task.progress',
  'agent.spec',
  'turn.started',
]);

// A /compact turn is in flight when the latest top-level `msg.user` is `/compact` — bare, or with
// a focus argument (the daemon's compaction sends `/compact <focus>`, ADR 0063 § 6) — and no
// `compact.boundary` has been logged since. The compaction is a black box with no incremental
// progress, so the indicator it drives is indeterminate; the caller adds that the session is
// `running` (architecture.md § Adapter, protocol.md § 5).
const awaitingCompactFold: LogFold<boolean> = {
  init: () => false,
  step: (awaiting, event) => {
    if (event.parent !== undefined || !fluxEvent.isKnown(event)) return awaiting;
    if (event.type === 'msg.user') {
      const text = event.payload.text.trim();
      return text === '/compact' || text.startsWith('/compact ');
    }
    return event.type === 'compact.boundary' ? false : awaiting;
  },
};

const emptyChat: Chat = Object.freeze({ rows: [], clearedAt: 0 });

// The chats by their key, null for main; a row returns a fresh wrapper, a hidden event the
// value given.
const chatsFold: LogFold<{ byView: Map<string | null, Chat> }> = {
  init: () => ({ byView: new Map() }),
  step: (acc, event) => {
    if (hiddenTypes.has(event.type)) return acc;
    const view = event.parent ?? null;
    const chat = acc.byView.get(view) ?? { rows: [], clearedAt: 0 };
    if (event.type === 'session.cleared') chat.clearedAt = event.seq;
    chat.rows.push(event);
    acc.byView.set(view, chat);
    return { byView: acc.byView };
  },
};

export interface SessionTimeline extends MessageReply, RowWindow, BoxTurns {
  // The open session's facts (store/session-facts), undefined until its log is open.
  facts: ComputedRef<ChatLog['facts'] | undefined>;
  tasks: ComputedRef<SessionTask[]>;
  // The rows the strip lists: current tasks (store/session-tasks) and the open chat's task,
  // kept while viewed even when its turn is over.
  strip: ComputedRef<SessionTask[]>;
  // The open chat: null for main, else the task's `toolUseId`.
  view: Ref<string | null>;
  // The open task's row, null on main or once the task is gone (a cleared context).
  task: ComputedRef<SessionTask | null>;
  // A /compact turn with no boundary yet; the screen shows an indeterminate "Compacting…"
  // indicator while this and `running` hold.
  awaitingCompaction: ComputedRef<boolean>;
  // The operator's comments not yet sent (store/pending-comments), for the composer's tray.
  comments: ComputedRef<PendingComment[]>;
  // Whether a `msg.user` row is a write the box still holds, or one it dropped (store/held-writes,
  // ADR 0042 § 20); null for one delivered as usual.
  heldOf: (event: FluxEvent) => HeldState | null;
  // The operator's dropped writes on offer as drafts, oldest first, before any device's dismissal.
  offers: ComputedRef<DraftOffer[]>;
  select: (view: string | null) => void;
}

// The rows come from the log's `events`; everything told of the whole log comes from its `facts`
// (store/session-facts), which stay whole however much of the log is held. `older` brings more of
// it into `events`, back to a given seq or a page (store/session-logs).
export const useSessionTimeline = (
  log: () => ChatLog | undefined,
  older: Older = () => Promise.resolve(false),
): SessionTimeline => {
  const facts = computed(() => log()?.facts);
  const events = (): readonly FluxEvent[] => log()?.events ?? [];
  const listed = (): readonly FluxEvent[] => facts.value?.list ?? [];
  const view = ref<string | null>(null);
  const collected = useLogFold(listed, sessionTasks.fold);
  const tasks = computed(() => sessionTasks.flatten(collected.value, facts.value));
  const task = computed(() => tasks.value.find((t) => t.toolUseId === view.value) ?? null);
  const strip = computed(() => tasks.value.filter((t) => t.current || t.toolUseId === view.value));
  const chats = useLogFold(events, chatsFold);
  const rowWindow = useRowWindow({
    events: () => log()?.events,
    chat: () => chats.value.byView.get(view.value) ?? emptyChat,
    start: () => (view.value === null ? 1 : (task.value?.seq ?? 1)),
    older,
  });
  const awaitingCompaction = useLogFold(listed, awaitingCompactFold);
  const pending = useLogFold(listed, pendingComments);
  const comments = computed(() => [...pending.value.added.values()]);
  const held = useLogFold(listed, heldWrites.fold);
  const offers = computed(() => [...held.value.offers.values()].toSorted((a, b) => a.seq - b.seq));
  return {
    ...useMessageReply(listed),
    ...useBoxTurns(listed, view),
    ...rowWindow,
    facts,
    tasks,
    strip,
    view,
    task,
    awaitingCompaction,
    comments,
    heldOf: (event) =>
      event.type === 'msg.user' ? heldWrites.stateOf(held.value, event.seq) : null,
    offers,
    select: (next) => {
      view.value = next;
      rowWindow.trim();
    },
  };
};
