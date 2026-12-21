// The daemon's own needs gone up a chain (ADR 0063 § 8): a managed manager's untaken wake
// (`stuck`) or tripped breaker (`paused`), about that manager. Each is its own need, so none
// coalesces (coalesce-entry.ts), and no storm counts, starts on or demotes one (§ 11).
export const upKinds: ReadonlySet<string> = new Set(['stuck', 'paused']);
