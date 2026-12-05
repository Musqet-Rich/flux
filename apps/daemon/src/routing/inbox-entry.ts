// One entry in a `chain` manager's inbox (ADR 0042 § 7): an outcome of a session it manages,
// waiting to be delivered as a wake, or riding along with the operator's next message.
//
// States: `queued` → `in_flight` (bound to the wake turn by `wakeSeq`) → `delivered`; back to
// `queued` on a failed or interrupted turn; `escalated` once it went to the phone instead (§ 10);
// `superseded` when a newer entry replaced it (coalescing); `dropped` when its ask was settled
// some other way (§ 9).
export type EntryState =
  | 'queued'
  | 'in_flight'
  | 'delivered'
  | 'escalated'
  | 'superseded'
  | 'dropped';

export interface NewEntry {
  // Copies routed to several managers share one id (§ 5), so ids are unique per manager only.
  id: string;
  // The manager whose inbox holds it.
  manager: string;
  // The session it is about.
  child: string;
  // `ask`; a note (`context-high`, `write.dropped`, `note`); or a state entry: a turn report
  // (`done`, `blocked`, `needs`, `info`, `stopped`), `crashed`, `restarted`, `idle`, …
  kind: string;
  waking: boolean;
  // The entry's line, already flattened, escaped and capped (routing/entry-text.ts).
  text: string;
  // The seq of the turn's final reply, its last `msg.assistant` (§ 22 R2), on the child's log;
  // absent when the turn had none.
  replySeq?: number;
  // The ask an `ask` entry stands for, so settling it elsewhere drops the entry (§ 9).
  askId?: string;
  // § 5's `operator involved`: the operator's message, clipped; absent when not involved.
  operator?: string;
  // § 20's flags a `context-high` entry carries, kept across coalescing.
  operatorPushed?: boolean;
  stuckExempt?: boolean;
  // The other managers a copy of it went to (§ 5), which its line names; absent when none.
  also?: string[];
  // § 22's idle lane: the child was quiet when the turn ended ("idle, nothing queued").
  idle?: boolean;
  // The flag alone made it waking: a § 19 repeat's entry (route-drafts.ts).
  idleWoke?: boolean;
  // § 6's digest flush for a digest entry (digest-flush.ts): a `batch` send's, flushing with its
  // batch (`batch`, the child's tag), or a general's progress, flushing with a quiet subtree.
  digest?: 'batch' | 'progress';
  batch?: number;
}

export interface InboxEntry {
  id: string;
  manager: string;
  child: string;
  kind: string;
  waking: boolean;
  text: string;
  replySeq: number | null;
  askId: string | null;
  operator: string | null;
  also: string[];
  idle: boolean;
  // The child got new work while it was in flight (create-inbox-store.ts `unidle`).
  stale: boolean;
  // Waking only by the idle flag (`inbox.idle` bit 4), so digest once the flag goes.
  idleWoke: boolean;
  // § 6: the batch a `batch` digest entry flushes with; null for any other entry.
  batch: number | null;
  // § 6: a general's progress entry, `due` once its flush has become due; null for any other.
  progress: 'waiting' | 'due' | null;
  operatorPushed: boolean;
  stuckExempt: boolean;
  state: EntryState;
  // What it superseded, one line ("crashed 10:02 → done 10:20"); empty when nothing.
  history: string;
  // The ids it superseded, oldest first, for the `wake` event.
  supersedes: string[];
  // The seq of the `wake` event, on the manager's log, of the delivery carrying it.
  wakeSeq: number | null;
  failures: number;
  // When the child's outcome first arrived: the earliest of everything it superseded (§ 10's
  // 30-minute clock). `createdAt` is when this entry itself was made.
  arrivedAt: string;
  createdAt: string;
  updatedAt: string;
}
