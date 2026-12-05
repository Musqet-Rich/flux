import type { HarnessKind } from './event-payloads.ts';

// What a daemon tells a device about itself in the `hello` result (protocol.md § 7), apart from
// its name and sessions. Every field is optional: a daemon built before one shipped omits it, and
// the device feature-detects rather than assuming it is present.

export interface HelloFlags {
  vapidPublicKey?: string;
  // Harnesses whose binary the box found at start; absent from older daemons (claude only).
  agents?: HarnessKind[];
  // The daemon's app version (semver, ADR 0021).
  version?: string;
  // The box's home directory, so the device can show a path as `~/…`.
  home?: string;
  // The box tracks context size and takes the `flux.contextHighTokens`/`contextRedTokens`
  // settings (ADR 0042 § 20); an older daemon's settings guard rejects those keys, so the device
  // offers them only when this is true.
  context?: boolean;
  // The box stamps `alert: true` on the live frame of every event that qualifies for a push
  // (ADR 0042 § 13); the device rings on that stamp alone when this is true, and by its own
  // reading of the settings (today's rule) otherwise.
  alerts?: boolean;
  // The box computes the tree rows' data (ADR 0042 § 17, attention-summary.ts): a session with no
  // `attention` then has no chip to show, rather than coming from a box that never sends one, so
  // the device must not fall back to reading `waiting_user` as "needs you". Set while the chain
  // gate is open.
  attention?: boolean;
  // The box takes the operator's tree calls (`sessions.setParent`, `sessions.setChain`,
  // `sessions.create`'s `parent`) and `Settings.chainAgents` (ADR 0042 § 17): the device offers
  // the tree's menus, the parent picker and the chain settings only when this is true. Set while
  // the chain gate is open, which is never before the flip.
  hierarchy?: boolean;
  // The box takes `sessions.setPreview` and sends `SessionSummary.previewUrl` (ADR 0044); the
  // device shows the session panel's Preview tab only when this is true.
  preview?: boolean;
}
