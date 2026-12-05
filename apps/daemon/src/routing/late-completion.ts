import type { InboxStore } from './create-inbox-store.ts';
import type { DigestFlushOptions } from './digest-flush.ts';
import { entryText } from './entry-text.ts';
import type { Draft, Drafts } from './route-drafts.ts';
import { routePlan } from './route-plan.ts';
import type { QuietProbe } from './subtree-quiet.ts';
import { subtreeQuiet } from './subtree-quiet.ts';
import type { TurnTally } from './turn-tally.ts';

// § 6's late completion (ADR 0042): a `chain` manager whose campaign finishes after its last turn
// was judged still reports to its parent. The router records, per manager, its last turn that was
// not `operator`-only or `self` (route-turn.ts): whether a waking entry, or any `stopped`, went
// for it, and what a late report would say. The test runs when the manager is idle (not active
// under § 4's test), its subtree quiet and nothing due in its own inbox, digest flushes included
// (so a breaker-paused or held manager with a due flush waits). It is re-run whenever that may
// have become true: any session going idle or ending (the manager's own wake turn settles before
// its idle, so its inbox has drained by then), a hold ending and a process exit. It fires at most
// once per turn: a `done` that went only as a digest becomes a fresh waking `done`, which
// supersedes a queued digest copy; a turn with no `done` becomes a waking `stopped` with its reply
// tail and reports, digest when its question is a § 19 repeat or already waking in the parent's
// inbox. Never for the field marshal or an orphan, which have no live parent. The records live in
// memory: after a daemon restart a turn from before it is not re-judged (S2-17's restarts).

export interface TurnRecord {
  // A waking entry, or a `stopped`, already went for the turn (or late completion fired).
  woke: boolean;
  // It ended with a `done`: `text` is that report; otherwise § 19's `stopped` text.
  done: boolean;
  text: string;
  replySeq?: number;
  // Its question is a § 19 repeat.
  repeat: boolean;
}

export interface LateCompletion {
  // The manager's turn that was not `operator`-only or `self` ended with these drafts.
  ended: (manager: string, drafts: Drafts, tally: TurnTally) => void;
  // Re-runs the test on the session and each of its ancestors.
  recheck: (session: string) => void;
  forget: (session: string) => void;
}

export interface LateOptions extends DigestFlushOptions {
  inbox: InboxStore;
  probe: QuietProbe;
  write: (child: string, drafts: Drafts) => void;
}

const recordOf = (drafts: Drafts, t: TurnTally): TurnRecord => {
  const o = drafts.outcome;
  const woke = o === undefined || drafts.copies.some((c) => c.waking || c.kind === 'stopped');
  const done = o?.kind === 'done';
  const summaries = t.notifies.map((n) => n.summary);
  const text = done ? (o?.text ?? '') : entryText.stopped(t.reply?.text ?? '', summaries);
  const reply = o?.replySeq === undefined ? {} : { replySeq: o.replySeq };
  return { woke, done, text, repeat: o?.asked === 'repeat', ...reply };
};

const qualifies = (o: LateOptions, manager: string): boolean => {
  const tree = o.tree();
  const s = tree.get(manager);
  if (s?.chain !== true || s.archived === true || subtreeQuiet.active(s, o.probe)) return false;
  return subtreeQuiet.quiet(tree, o.inbox, manager, o.probe) && subtreeQuiet.nothingDue(o, manager);
};

const draftOf = (o: LateOptions, r: TurnRecord, parent: string, manager: string): Draft => {
  const reply = r.replySeq === undefined ? {} : { replySeq: r.replySeq };
  const base = { manager: parent, text: r.text, ...reply };
  if (r.done) return { ...base, kind: 'done', waking: true };
  const held = o.inbox
    .entries(parent, ['queued', 'in_flight'])
    .some((e) => e.child === manager && e.waking);
  return { ...base, kind: 'stopped', waking: !r.repeat && !held };
};

const fire = (o: LateOptions, records: Map<string, TurnRecord>, manager: string): void => {
  const r = records.get(manager);
  if (r === undefined || r.woke || !qualifies(o, manager)) return;
  const parent = routePlan.nearestLive(o.tree(), manager);
  if (parent === null) return;
  r.woke = true;
  o.write(manager, { copies: [draftOf(o, r, parent, manager)], notes: [] });
};

export const lateCompletion = (o: LateOptions): LateCompletion => {
  const records = new Map<string, TurnRecord>();
  return {
    ended: (manager, drafts, tally) => {
      records.set(manager, recordOf(drafts, tally));
    },
    recheck: (session) => {
      for (const m of [session, ...o.tree().ancestors(session)]) fire(o, records, m);
    },
    forget: (session) => {
      records.delete(session);
    },
  };
};
