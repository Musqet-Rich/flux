import type { TreeIndex } from '../tree/tree-index.ts';
import type { InboxStore } from './create-inbox-store.ts';
import type { DigestFlushOptions } from './digest-flush.ts';
import type { QuietProbe } from './subtree-quiet.ts';
import { subtreeQuiet } from './subtree-quiet.ts';

// § 6's progress flush (ADR 0042): a general's progress entry flushes when its holder's whole
// subtree goes quiet through a turn that wasn't `operator`-only. The router notes, per session,
// whether its last turn that wasn't `self` counts (`ended`); the mark is made only once the
// session is at rest (`atRest`, its `idle` or `ended`), so a turn a § 20 sequence or a folded
// write carries straight on from never marks a flush while the subtree is busy again. Then each
// `chain` ancestor whose subtree is quiet, due flushes below counted, has its queued progress
// entries marked due (digest-flush.ts).

export interface ProgressFlush {
  // `counts`: the turn was neither `operator`-only nor `self`; null for a `self` turn (§ 20's
  // nudge or compaction), which leaves what the turn before it decided.
  ended: (session: string, counts: boolean | null) => void;
  atRest: (session: string) => void;
  forget: (session: string) => void;
}

export interface ProgressOptions extends DigestFlushOptions {
  tree: () => TreeIndex;
  inbox: InboxStore;
  probe: QuietProbe;
}

const mark = (o: ProgressOptions, session: string): void => {
  const tree = o.tree();
  for (const a of tree.ancestors(session)) {
    const chain = tree.get(a)?.chain === true;
    if (chain && subtreeQuiet.quiet(tree, o.inbox, a, o.probe, { flush: o }))
      o.inbox.progressDue(a);
  }
};

export const progressFlush = (o: ProgressOptions): ProgressFlush => {
  const pending = new Set<string>();
  return {
    ended: (session, counts) => {
      if (counts === true) pending.add(session);
      if (counts === false) pending.delete(session);
    },
    atRest: (session) => {
      if (pending.delete(session)) mark(o, session);
    },
    forget: (session) => {
      pending.delete(session);
    },
  };
};
