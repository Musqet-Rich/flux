import type { SessionSummary } from '@flux/protocol';

// The shapes of the session tree (ADR 0042 § 17), built by build-session-tree.ts.

// A session as the tree reads it: the summary, plus the attention fields the box will send
// (§ 17 data). All three are optional, so a summary from a box that does not send them yet is
// read as it is today; once `SessionSummary` carries them, this adds nothing.
export interface TreeSession extends SessionSummary {
  // The state chip the box computed, loose so a later value never breaks the tree.
  attention?: string;
  // The row's line: the last report's `status:` or, with no parent, the latest reply's start.
  lastStatus?: string;
  // The last seq that counts as unread: audit rows and collapsed wake rows don't.
  unreadSeq?: number;
}

// Director, Lead and Builder are the roles in the tree; `flat` is a session under Unassigned
// that heads no branch (a flat session, a help session, a plain 0025 manager).
export type TreeRole = 'director' | 'lead' | 'builder' | 'flat';

export interface ChipCount {
  chip: string;
  count: number;
}

// A Lead's fold. `folded` is what is shown: the operator's choice, except that a branch
// holding a "needs you" is open whatever was chosen, which `forced` says.
export interface TreeBranch {
  folded: boolean;
  forced: boolean;
  // The chips of everything beneath the Lead, in chip precedence, and as one line.
  counts: ChipCount[];
  summary: string;
}

export interface TreeRow {
  session: TreeSession;
  role: TreeRole;
  // Indentation: 0 for the Director and for each Unassigned row heading a branch.
  depth: number;
  chip: string;
  status: string | null;
  unread: number;
  // A Lead's fold; null for every other row.
  branch: TreeBranch | null;
}

export interface TreeView {
  // The Leads the operator folded.
  folded: ReadonlySet<string>;
  // The last seq the operator saw each session at; undefined for one not seen yet.
  seen: (session: string) => number | undefined;
  // The box sends `attention` (from its hello once the flag ships). False or absent: the chip
  // falls back on the session's state, as for a box that predates it.
  attentionCapable?: boolean;
}

export interface SessionTree {
  // The Director, which Home and launch open; null when there is none.
  home: string | null;
  // The Director's tree, its rows in order, a folded Lead's rows left out.
  rows: TreeRow[];
  // Everything else that is not archived, in the same order and shape.
  unassigned: TreeRow[];
  // Whether the Unassigned rows sit under a heading: with no `chain` manager, they are simply
  // the session list, and with no rows there is nothing to head.
  heading: boolean;
  // How many sessions show "needs you", folded or not: the tree button's badge.
  needsYou: number;
  // How many sessions have something unread, folded or not: the tree button's unread mark.
  unread: number;
}
