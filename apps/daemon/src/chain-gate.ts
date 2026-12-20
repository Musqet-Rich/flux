// ADR 0042 step 2 landed as several PRs, with releases cut between them, so `chain` was refused
// everywhere it can be set until the last of them flipped `on` (design note, Consequences); it is
// on now that routing is built. Off, no session is `chain` or has a `chain` parent, so nothing
// routes. `DaemonConfig.chainGate`, carried on the handler context, overrides it (tests turn it
// off, or on explicitly); `open` reads that override, else `on`.
//
// Behind it: the tree rules (tree/: one root, live parent, no cycle, and the tiers by depth of
// ADR 0063 § 1 with their caps of 8 Leads and 8 Builders per Lead, tree/tiers.ts), a `chain` manager's verbs narrowed to its subtree
// (manager/chain-scope.ts), routing, delivery, holds, escalation and the tree rows' data.
const on = true;

export const chainGate: {
  readonly on: boolean;
  open: (ctx: { chainGate?: boolean }) => boolean;
} = {
  on,
  open: (ctx) => ctx.chainGate ?? on,
};
