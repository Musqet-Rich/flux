import type { Ephemeral, SessionSummary } from '@flux/protocol';

// The two live-only tree frames (ADR 0042 § 17), each sent only when what it carries changed
// since it was last sent for that session. `session.parent` restates the whole tree position,
// with the "was under X" hint (§ 15) that goes with it.

export interface AttentionFrames {
  attention: (s: SessionSummary) => void;
  tree: (s: SessionSummary) => void;
  // Records the tree position as already known, without sending (the state at connect).
  seen: (s: SessionSummary) => void;
}

const treeKey = (s: SessionSummary): string =>
  JSON.stringify({
    parent: s.parent,
    chain: s.chain,
    down: s.down,
    wasUnder: s.wasUnder,
    tier: s.tier,
    archived: s.archived,
  });

const parentFrame = (s: SessionSummary): Ephemeral => ({
  type: 'session.parent',
  session: s.session,
  ...(s.parent === undefined ? {} : { parent: s.parent }),
  ...(s.chain === true ? { chain: true } : {}),
  ...(s.down === true ? { down: true } : {}),
  ...(s.wasUnder === undefined ? {} : { wasUnder: s.wasUnder }),
  ...(s.tier === undefined ? {} : { tier: s.tier }),
  ...(s.archived === true ? { archived: true } : {}),
});

export const attentionFrames = (emit: (data: Ephemeral) => void): AttentionFrames => {
  const sent = new Map<string, string>();
  const trees = new Map<string, string>();
  return {
    attention: (s) => {
      if (s.attention === undefined) return;
      const frame: Ephemeral = {
        type: 'session.attention',
        session: s.session,
        attention: s.attention,
        ...(s.lastStatus === undefined ? {} : { lastStatus: s.lastStatus }),
        ...(s.unreadSeq === undefined ? {} : { unreadSeq: s.unreadSeq }),
        ...(s.prWait === undefined ? {} : { prWait: s.prWait }),
      };
      const key = JSON.stringify(frame);
      if (sent.get(s.session) === key) return;
      sent.set(s.session, key);
      emit(frame);
    },
    tree: (s) => {
      const key = treeKey(s);
      if (trees.get(s.session) === key) return;
      trees.set(s.session, key);
      emit(parentFrame(s));
    },
    seen: (s) => {
      trees.set(s.session, treeKey(s));
    },
  };
};
