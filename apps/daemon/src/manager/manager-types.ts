import type { AgentSpec, FluxEvent, RpcMethods, SessionSummary } from '@flux/protocol';

import type { ReportStore } from '../chain-floor/create-report-store.ts';
import type { LastReports } from '../attention/last-report.ts';
import type { ControlRequest } from '../create-control-socket.ts';
import type { EventLog } from '../create-event-log.ts';
import type { HeldStore } from '../create-held-store.ts';
import type { SessionRecord, SessionStore } from '../create-session-store.ts';
import type { SessionSupervisor } from '../create-session-supervisor.ts';
import type { SessionWaits } from './create-session-waits.ts';
import type { Unfinished } from './unfinished-work.ts';

// The types every manager verb shares (ADR 0025; manager-control.ts dispatches).

export type OpenParams = RpcMethods['sessions.create']['params'];
export type ManagerAction = 'open' | 'send' | 'close' | 'read';
export type Audit = (target: string, action: ManagerAction, detail: string) => void;

export interface ManagerControlOptions {
  log: EventLog;
  sessions: SessionStore;
  supervisor: (record: SessionRecord) => SessionSupervisor;
  emit: (event: FluxEvent) => void;
  // The shared create op (create-session-handlers.ts), emitting `session.created` as it does on the
  // wire; returns the new session's summary. `opener` (the calling manager, ADR 0042 § 9) is written
  // with the row, so it is there even if the create fails after the insert.
  openSession: (params: OpenParams, opener: string) => Promise<SessionSummary>;
  // The shared archive op (session-lifecycle.ts): closes the agent and hides the session. `by`,
  // the manager closing it, is told to the router first (ADR 0042 § 19: no entry for itself).
  archiveSession: (session: string, by?: string) => Promise<void>;
  // The shared clear op (session-lifecycle.ts), for a `/clear` sent as text (ADR 0034); `by` as
  // for the archive.
  clearSession: (session: string, by?: string) => Promise<{ seq: number }>;
  // A revive's unarchive (ADR 0063 § 13.3): the shared op (session-lifecycle.ts), refused with
  // `conflict` when its parent is at the cap (tree/tiers.ts). Absent in tests that skip it, where
  // a send to an archived session is refused (manager/reuse-gate.ts).
  unarchiveSession?: (session: string) => Promise<void>;
  // What a fresh send would refuse on (ADR 0063 § 13.4, manager/unfinished-work.ts), each cause in
  // words, none when it may be cleared. Absent in tests that skip it, where a fresh send is refused.
  // A PR not known ended is read from GitHub first, unless the send is `refused` already; one still
  // not ended that nobody watches is watched for `caller`. The gate calls `wake` unless it clears.
  unfinished?: (target: SessionRecord, caller: string, refused: boolean) => Promise<Unfinished>;
  // Logs what is known of a revived Builder's PRs without waking it (pr-poller.ts `settle`), as it
  // is about to be cleared; returns what wakes it if it is not.
  settlePrs?: (session: string) => () => void;
  // The shared rename op (session-lifecycle.ts), logging `session.renamed` with `by`, the manager
  // renaming it, as its audit; returns the title as stored, trimmed.
  renameSession: (session: string, title: string, by: string) => string;
  // The saved Agents, to refuse opening a manager (§6).
  getAgents: () => AgentSpec[];
  // Whether the chain gate is open (ADR 0042 § 1, chain-gate.ts); absent means the gate constant.
  chainOpen?: () => boolean;
  // The seq ranges of each session's nudge and compact turns (ADR 0042 § 20), skipped by a read
  // so it still shows the last real reply, and the writes held while it compacts, which a read
  // names and a wait counts as pending (ADR 0046); absent in tests that do not exercise them.
  held?: Pick<HeldStore, 'skips' | 'held'>;
  // How a `chain` manager wants each child reported (ADR 0042 § 6), recorded at open and send;
  // absent in tests that do not exercise it.
  reports?: ReportStore;
  // The operator holds (ADR 0042 § 5, hold/create-holds.ts): a held target refuses a manager's
  // send and close, and the list shows the hold; absent in tests that skip them.
  holds?: {
    refuse: (manager: string, target: string) => void;
    kind: (session: string) => string | null;
  };
  // A repository name or path resolved as the open resolves it (resolve-repo-name.ts), refusing an
  // unknown or ambiguous name with the candidates; the list's `repo` filter (ADR 0046 § 4). Absent
  // in tests that do not exercise it, where the path is taken as given. With `reach`, a refusal
  // names only those repositories (resolve-repo-name.ts `reach`).
  resolveRepo?: (repo: string, reach?: readonly string[]) => Promise<string>;
  // Each session's last report (ADR 0046 § 2), shown by the list; absent in tests that skip it.
  lastReports?: Pick<LastReports, 'get'>;
  // The event fan-out's waits (ADR 0046 § 1), which the session wait (`flux send --wait`) and
  // the kept `/compact`s listen on; absent in tests that do not wait.
  waits?: Pick<SessionWaits, 'watch'>;
  // A manager's `/compact` kept for a busy session until its next quiet moment (ADR 0056); absent
  // in tests that do not exercise it, where a busy session refuses the `/compact`. Typed here, not
  // imported from create-compact-queue.ts, to keep this file's imports few.
  compacts?: {
    queue: (session: string, run: () => Promise<boolean>) => void;
    drop: (session: string) => void;
  };
}

type SocketRequest = Extract<
  ControlRequest,
  {
    type:
      | 'sessions.list'
      | 'session.open'
      | 'session.send'
      | 'session.update'
      | 'session.read'
      | 'events.read'
      | 'session.broadcast';
  }
>;

// A broadcast's copy to one target (ADR 0063 § 5.5, manager-broadcast.ts) carries its `label`,
// put before the text the agent gets; the audit and the command checks read the text alone.
// Only the fan sets it: the control socket's frames are read by their own guard.
export type ManagerRequest =
  | Exclude<SocketRequest, { type: 'session.send' }>
  | (Extract<SocketRequest, { type: 'session.send' }> & { label?: string });
