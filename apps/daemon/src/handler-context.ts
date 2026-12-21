import type { EnvSettings, HarnessKind, RpcMethods } from '@flux/protocol';

import type { Presence } from './create-presence.ts';
import type { PushActivity } from './create-push-schedule.ts';
import type { SessionRecord } from './create-session-store.ts';
import type { SessionSupervisor } from './create-session-supervisor.ts';
import type { ShellRunner } from './create-shell-runner.ts';
import type { Services } from './open-services.ts';

// Re-exported so the handler composition root (create-rpc-handlers.ts) reaches the handler-map
// type through the context module it already imports, keeping it within its dependency budget.
export type { RpcHandlers } from './create-rpc-router.ts';
// The wrapper that tells the push schedule of a device's writes (ADR 0060) rides the same channel.
export { deviceWrites } from './device-writes.ts';

// What the `daemon.update` / `daemon.checkUpdate` handlers need (ADR 0021/0022): the running
// version and the shared semver decide whether a target is installable; `distDir` is null on a
// dev build (run from source), which is refused; `apply` fires the async fetch→verify→swap→exit
// and returns at once; `check` discovers the newest release and dry-run verifies it WITHOUT
// applying (composition root wires it with the real fetch and repo).
export interface UpdateService {
  currentVersion: string;
  distDir: string | null;
  // Starts an update, or, with one under way, returns the version it installs when that is not
  // `target`. `now`: the update does not wait for busy sessions, or stops waiting (ADR 0048).
  apply: (target: string, now?: boolean) => string | null;
  check: () => Promise<RpcMethods['daemon.checkUpdate']['result']>;
}

// Everything an RPC handler may touch (architecture.md § Daemon). Handlers get this and nothing
// else, so what the wire can reach is visible in one place. The service types are named through
// `Services` rather than imported one by one to stay inside the per-file import budget.
export interface HandlerContext {
  daemonName: string;
  // The flux user's home directory, sent on `hello` so the device can show paths as `~/…`.
  home: string;
  // base64url of the raw P-256 VAPID public key; the PWA subscribes with it (ADR 0013).
  vapidPublicKey: string;
  // What only the environment sets; reported read-only by `settings.get`.
  env: EnvSettings;
  // Harnesses whose binary was found at start (detect-agents.ts); the rest are `agent_unavailable`.
  agents: HarnessKind[];
  worktreesDir: string;
  log: Services['log'];
  sessions: Services['sessions'];
  devices: Services['devices'];
  comments: Services['comments'];
  attachments: Services['attachments'];
  push: Services['push'];
  // The sessions the operator's devices show (ADR 0049); absent in tests that skip it.
  presence?: Presence;
  // The push schedule (ADR 0060 § 2): told of the operator's writes, archives and local scripts;
  // absent in tests that skip it.
  pushes?: PushActivity;
  settings: Services['settings'];
  spend: Services['spend'];
  // Who wrote each shared-folder file (ADR 0063 § 9), for `shared.recent`.
  sharedWriters: Services['sharedWriters'];
  // Context size and levels (ADR 0042 § 20): re-levelled on a threshold change, a clear or a
  // restart that changes the model.
  context: Services['context'];
  // Held writes (ADR 0042 § 20): dropped by a clear, a restart or an archive.
  held: Services['held'];
  // The router (ADR 0042 § 5), told of an operator interrupt; absent in tests that skip routing.
  router?: Services['router'];
  // Delivery (ADR 0042 § 7), told of an operator interrupt; absent in tests that skip routing.
  delivery?: Services['delivery'];
  // The chain managers' inboxes (ADR 0042 § 7): a deleted session's settled entries go.
  inbox?: Services['inbox'];
  // The tree rows' data (ADR 0042 § 17): told of interrupts and tree calls; absent in tests that
  // skip it.
  attention?: Services['attention'];
  // The operator holds (ADR 0042 § 5): started by the operator's send and interrupt, ended by
  // `sessions.release`; absent in tests that skip them.
  holds?: Services['holds'];
  // The managers' session waits (ADR 0046 § 1): an archive, which logs no event, wakes them.
  waits?: Services['waits'];
  // The managers' `/compact`s kept for busy sessions (ADR 0056): a clear, restart, archive or
  // operator interrupt drops the session's; absent in tests that skip them.
  compacts?: Services['compacts'];
  // The PR poller (ADR 0045): an unarchive watches the PRs the session published again, which the
  // archive let go (pr-poller.ts `prune`); absent in tests that skip it.
  prPoller?: Pick<Services['prPoller'], 'observe'>;
  harnessConfig: Services['harnessConfig'];
  skills: Services['skills'];
  git: Services['git'];
  supervisor: (record: SessionRecord) => SessionSupervisor;
  closeSupervisor: (session: string) => Promise<void>;
  // The running sessions spawned with the reply-is-status line that now have a live parent, each
  // named once (create-reply-spawns.ts, #226); absent in tests that skip it.
  replyLapsed?: () => string[];
  // Drops the agent's own state for an archived session (create-agent-commands.ts).
  forgetAgentSession: (session: string) => void;
  // Forgets a device everywhere: trust list, push subscriptions, live channels.
  revokeDevice: (deviceId: string) => Promise<void>;
  // Self-update (ADR 0022): validates a `daemon.update` target and kicks off the install.
  update: UpdateService;
  // The process registry (ADR 0063 § 14): `process.*`, and an archive or delete stops the
  // session's processes; absent in tests that skip it.
  processes?: Services['processes'];
  // Whether a plain archive may remove the session's worktree, its work merged (ADR 0063 slice 32,
  // housekeeping/merged-worktree.ts); absent in tests that skip it, which then keep every worktree.
  mergedWorktree?: (record: SessionRecord) => Promise<boolean>;
  // Operator command runner (ADR 0026): one-off, ephemeral shell execution, keyed per device.
  shell: ShellRunner;
  // A test's override of the chain gate (ADR 0042 § 1); read through `chainGate.open`, never
  // directly, since absent means the gate constant.
  chainGate?: boolean;
}

// A types-only module still needs a runtime export named as the file for the module shape rule
// and for the coverage table; this is that export.
export const handlerContext = { version: 1 } as const;
