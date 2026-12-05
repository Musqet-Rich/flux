import type { Ephemeral, FluxEvent, KnownEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { chainGate } from '../chain-gate.ts';
import type { SessionStore } from '../create-session-store.ts';
import type { AttentionFrames } from './attention-frames.ts';
import { attentionFrames } from './attention-frames.ts';
import type { Run } from './attention-row.ts';
import { attentionRow } from './attention-row.ts';
import type { LastReports } from './last-report.ts';
import { lastReport } from './last-report.ts';
import type { RoutingCounts } from './routing-counts.ts';
import { routingCounts } from './routing-counts.ts';

// The tree rows' data (ADR 0042 § 17): reads every logged event after the other sinks (the router
// first, so the inbox is current), keeps each session's attention columns (attention-row.ts) and
// sends `session.attention` when its chip, `status:` line or unread seq changed (only when the
// row is written, so a turn's own events send none: attention-row.ts), and
// `session.parent` when an operator tree call moved it (attention-frames.ts). Also keeps the § 6
// counters (routing-counts.ts). With the chain gate closed it reads and writes nothing, so no
// summary changes, except each session's last report (ADR 0046 § 2, last-report.ts), which is on
// no summary and is kept whatever the gate, for the manager tools. Later slices call
// `treeChanged` when they set `down` (§ 10), and feed the chip's `paused` and `held`
// (attention-chip.ts).

export interface Attention {
  connect: (sinks: { emitEphemeral: (data: Ephemeral) => void; chainGate?: boolean }) => void;
  observe: (event: FluxEvent) => void;
  // Connected with the chain gate open: summaries carry the data, and `hello.attention` says so.
  live: () => boolean;
  // The operator interrupted the session's turn: its end is theirs, never a crash.
  interrupted: (session: string) => void;
  // The operator wrote to the session (ADR 0057): a "needs you" clears even mid-turn.
  operatorWrote: (session: string) => void;
  // The tree may have moved: each session whose parent, chain or down changed gets its frames.
  treeChanged: () => void;
  // Writes the unread seqs a turn's events kept in memory, before a session list is sent.
  flush: () => void;
  counts: RoutingCounts;
  // Each session's last report (ADR 0046 § 2), kept whether the gate is open or not.
  lastReports: LastReports;
}

interface Parts {
  db: DatabaseSync;
  sessions: SessionStore;
  row: ReturnType<typeof attentionRow>;
  counts: RoutingCounts;
  runs: Map<string, Run>;
}

const runOf = (runs: Map<string, Run>, session: string): Run => {
  const found = runs.get(session);
  if (found !== undefined) return found;
  const run = { inTurn: false, interrupted: false, asking: false, wakeOnly: false };
  runs.set(session, run);
  return run;
};

const observeOne = (p: Parts, frames: AttentionFrames, event: KnownEvent): void => {
  const { sessions } = p;
  const created = event.type === 'session.created';
  if (created) {
    p.db
      .prepare('UPDATE sessions SET needs_you = 0 WHERE session = ? AND needs_you IS NULL')
      .run(event.session);
  }
  const record = sessions.get(event.session);
  const wrote = p.row.fold(event, record, runOf(p.runs, event.session));
  p.counts.observe(event, record.parent);
  // A device meets a new session by listing it (the summary carries its row), so only its place
  // in the tree goes as a frame; its first chip frame waits for a change, as for any session.
  if (!wrote && !created) return;
  const after = sessions.get(event.session);
  if (created && after.parent !== undefined) frames.tree(after);
  if (!wrote) return;
  frames.attention(after);
  // A manager's turn end settles its deliveries (§ 7): its children's `with_manager` may clear.
  if (record.chain !== true || event.type !== 'session.state') return;
  for (const s of sessions.list()) if (s.parent === event.session) frames.attention(s);
};

// Never thrown into the event path: a fault loses one update, not the session.
const guarded = (session: string, what: string, run: () => void): void => {
  try {
    run();
  } catch (error) {
    console.error(`flux daemon: session ${session}: ${what} failed: ${String(error)}`);
  }
};

// Called after the tree change has committed, so it never throws into its caller.
const treeFrames = (sessions: SessionStore, frames: AttentionFrames): void => {
  try {
    for (const s of sessions.list()) {
      frames.tree(s);
      frames.attention(s);
    }
  } catch (error) {
    console.error(`flux daemon: tree frames failed: ${String(error)}`);
  }
};

// Only a turn in progress can be interrupted; a late tap must not hide the next turn's crash.
const interruptedTurn = (p: Parts, session: string): void => {
  const run = runOf(p.runs, session);
  if (run.inTurn) run.interrupted = true;
};

// The operator's message cleared a latched "needs you" (ADR 0057): its chip goes to devices.
const operatorCleared = (p: Parts, frames: AttentionFrames, session: string): void => {
  guarded(session, 'attention', () => {
    if (p.row.operatorWrote(session)) frames.attention(p.sessions.get(session));
  });
};

// Every session gets its columns. No ask survives a start (settle-orphans.ts aborts any left open,
// without telling this tracker), so an escalated ask's needs you goes with it.
const started = (db: DatabaseSync): void => {
  db.exec('UPDATE sessions SET needs_you = 0 WHERE needs_you IS NULL OR needs_you = 2');
};

export const createAttention = (options: {
  db: DatabaseSync;
  sessions: SessionStore;
}): Attention => {
  const { db, sessions } = options;
  const counts = routingCounts(db, () => new Date());
  const parts: Parts = { db, sessions, row: attentionRow(db), counts, runs: new Map() };
  const lastReports = lastReport.store(db);
  let sinks: Parameters<Attention['connect']>[0] | null = null;
  let frames = attentionFrames(() => {});
  const open = (): boolean => sinks !== null && chainGate.open(sinks);
  return {
    connect: (given) => {
      sinks = given;
      frames = attentionFrames(given.emitEphemeral);
      if (!open()) return;
      started(db);
      for (const s of sessions.list()) frames.seen(s);
    },
    observe: (event) => {
      if (!fluxEvent.isKnown(event)) return;
      // Before the gate: every session's last report is kept, chain or not (ADR 0046 § 2). Each
      // has its own catch, so a fault in one never skips the other.
      guarded(event.session, 'last report', () => {
        lastReports.fold(event);
      });
      if (open()) {
        guarded(event.session, 'attention', () => {
          observeOne(parts, frames, event);
        });
      }
    },
    live: open,
    interrupted: (session) => {
      if (open()) interruptedTurn(parts, session);
    },
    operatorWrote: (session) => {
      if (open()) operatorCleared(parts, frames, session);
    },
    treeChanged: () => {
      if (open()) treeFrames(sessions, frames);
    },
    flush: () => {
      if (open()) parts.row.flush();
    },
    counts,
    lastReports,
  };
};
