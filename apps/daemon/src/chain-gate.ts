// ADR 0042 step 2 lands as several PRs, with releases cut between them, so `chain` is refused
// everywhere it can be set until the last of them flips `on` (design note, Consequences). With it
// off no session is `chain` or has a `chain` parent, so nothing routes. Tests turn it on through
// `DaemonConfig.chainGate`, carried on the handler context; `open` reads that override, else `on`.
const on = false;

export const chainGate: {
  readonly on: boolean;
  open: (ctx: { chainGate?: boolean }) => boolean;
} = {
  on,
  open: (ctx) => ctx.chainGate ?? on,
};
