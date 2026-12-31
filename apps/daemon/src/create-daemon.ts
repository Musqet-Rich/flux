import type { Ephemeral, FluxEvent, HarnessKind, SessionAccount } from '@flux/protocol';

import { createAgentCommands } from './create-agent-commands.ts';
import type { AttachedControl } from './attach-control.ts';
import { attachControl } from './attach-control.ts';
import type { HostTransport, ShellRunner, TransportStatus } from './connect-relay.ts';
import { connectRelay, createShellRunner } from './connect-relay.ts';
import type { BoxSessions, DaemonUpdate, UpdateDeps } from './create-update-service.ts';
import { createUpdateService } from './create-update-service.ts';
import type { PairingGate } from './create-pairing-gate.ts';
import { createPairingGate } from './create-pairing-gate.ts';
import { createRpcHandlers } from './create-rpc-handlers.ts';
import type { Notifier, Presence, PushEvery, PushSchedule } from './open-notifier.ts';
import { openNotifier } from './open-notifier.ts';
import type { SupervisorPool } from './create-supervisor-pool.ts';
import { createSupervisorPool } from './create-supervisor-pool.ts';
import type { Services, ServicesOptions } from './open-services.ts';
import { openServices } from './open-services.ts';

// Re-exported so the CLI (index.ts) reaches the install-dir detector through the daemon module it
// already imports, keeping index.ts within its dependency budget; `distDir` is a DaemonConfig
// field, so the detector belongs to this module's surface. `runHelp` (the `flux help` seam) rides
// the same channel: pure bundled text, no daemon, but routed here so index.ts stays within budget.
export { detectDistDir } from './update/detect-dist-dir.ts';
export { runHelp } from './help/run-help.ts';
// The default relay rides the same channel: index.ts falls back to it when FLUX_RELAY_URL is unset,
// routed here so index.ts stays within its dependency budget.
export { defaultRelayUrl } from './default-relay-url.ts';
// The account reader (account/create-account-usage.ts) rides the same channel: index.ts hands it
// the environment the agent inherits, so a test daemon never reads the real home.
export { claudeAccountReader } from './claude/claude-account-reader.ts';
// The PATH the daemon hands on (clean-path.ts) rides the same channel.
export { cleanPath } from './clean-path.ts';

// Composition root: wires the stores, the git service, the session supervisors, the device
// channels and the relay transport together (architecture.md § Daemon).

export interface DaemonConfig {
  dataDir: string;
  relayUrl: string;
  reposDir: string;
  daemonName: string;
  // VAPID subject (RFC 8292), a mailto: or https: URL the push services may contact.
  pushSubject: string;
  claudeCommand?: string;
  piCommand?: string;
  // pi's `--provider` / `--model`; unset, pi uses its own settings.json defaults.
  piProvider?: string;
  piModel?: string;
  // The opencode binary (`FLUX_OPENCODE`), default `opencode` on PATH (ADR 0027); absent is fine,
  // opencode simply does not appear in `hello.agents` and cannot be picked.
  opencodeCommand?: string;
  // The flux user's `~/.claude`; the PWA edits CLAUDE.md and settings.json there.
  claudeDir: string;
  // The flux user's home directory, for showing paths on the device as `~/…`.
  home: string;
  // How patiently each agent is closed on stop, per stage (close-child.ts).
  closeGraceMs?: number;
  // The installed bundle directory (siblings of the running index.mjs), or null when run from
  // source (ADR 0022); self-update is refused on a dev build. index.ts detects it from argv.
  distDir?: string | null;
  // Release repo slug for self-update fetches (`FLUX_RELEASE_REPO`); defaults inside fetchRelease.
  releaseRepo?: string;
  // Whether `chain` managers may be set (ADR 0042 § 1, chain-gate.ts); tests only, the default is
  // the gate constant.
  chainGate?: boolean;
  // The account Claude Code is logged in as now (claude-account-reader.ts), read at each Claude
  // spawn and `rate_limit` reading; absent, no account is recorded.
  claudeAccount?: () => SessionAccount | null;
  // Tests only: the self-update's fetch, keys, exit and wait clock (create-update-service.ts).
  update?: UpdateDeps;
  // Tests only: what runs the push schedule's periodic tick (create-push-schedule.ts `every`);
  // absent, every 30 seconds.
  pushEvery?: PushEvery;
  // `flux daemon` takes the data directory's lock before anything opens it (open-services.ts);
  // absent, the start takes it, as `flux devices` never does.
  lockFirst?: boolean;
}

export interface Daemon {
  // Takes the data dir lock (`conflict` if another daemon holds it), settles what the last
  // daemon left behind, binds the control socket, connects to the relay.
  start: () => Promise<ReturnType<Services['settle']>>;
  // Bounded (ADR 0017): control connections drop, agents are closed with
  // escalation, then the stores close and the lock is released.
  stop: () => Promise<void>;
  // For a shutdown that cannot wait for `stop` (a second signal, its budget spent): every
  // agent's process group is SIGKILLed and the lock released, synchronously.
  abandon: () => void;
  pairingUrl: () => string;
  devices: Services['devices']['devices'];
  // Revokes a device: trust, push subscriptions and any live channel (`flux devices rm`).
  removeDevice: (deviceId: string) => Promise<void>;
  status: () => TransportStatus;
  controlSocket: string;
  agents: HarnessKind[];
}

interface Parts {
  services: Services;
  supervisors: SupervisorPool;
  transport: HostTransport;
  control: AttachedControl;
  gate: PairingGate;
  agents: HarnessKind[];
  shell: ShellRunner;
  // Sends the `restarted` push when a start drops held writes or interrupted routed work (ADR
  // 0042 §§ 12, 20).
  push: Notifier['push'];
  // Tells each session a self-update stopped, after its start (ADR 0048).
  // `recordStop`: before any agent is closed, a stop records what it stops, for the next start.
  update: Pick<DaemonUpdate, 'tell' | 'recordStop'>;
  // Writes the manual every role card names and clears a killed daemon's agent settings files
  // (create-agent-commands.ts), before any agent spawns.
  prepare: () => void;
  // The push schedule's tick (ADR 0060 § 2), run from the start until the stop.
  pushes: Pick<PushSchedule, 'start' | 'stop'>;
}

// Store first so a device that is already gone from trust cannot re-handshake while its channel
// is being told; then push, kill any command it was running (ADR 0026, no orphans), then the
// channel.
const revoker =
  (services: Services, transport: () => HostTransport, shell: ShellRunner) =>
  async (deviceId: string): Promise<void> => {
    services.devices.remove(deviceId);
    services.push.removeDevice(deviceId);
    shell.disconnect(deviceId);
    await transport().revoke(deviceId);
  };

interface DaemonState {
  lock: ReturnType<Services['lock']> | null;
  stopped: boolean;
}

const startDaemon = async (parts: Parts, state: DaemonState) => {
  state.lock = parts.services.lock();
  try {
    // First-run seed of the default Agents (Help); idempotent, daemon-only (ADR 0008).
    parts.services.settings.seedDefaults();
    // Under the lock, so a second daemon refused it never rewrites the running one's manual.
    parts.prepare();
    // Before a device can type another, so only the last daemon's commands are looked at.
    await parts.shell.endLeft();
    // Settling, then ADR 0042 § 12's routing work, before any held write is resumed.
    const settled = parts.services.settle(parts.push);
    // Writes a self-update left held are delivered once settling is done (ADR 0042 § 20).
    for (const session of settled.resume ?? []) {
      const record = parts.services.sessions.get(session);
      parts.supervisors
        .get(record)
        .resume()
        .catch(() => {});
    }
    await parts.control.listen();
    parts.transport.start();
    // Starting the poller also turns any background PR waits a v1 daemon kept into subscriptions.
    parts.services.prPoller.start();
    parts.services.processes.start();
    parts.services.housekeeping.start();
    // The pushes the last daemon left waiting; any due while it was down go now, once.
    parts.pushes.start();
    // Once agents can reach the box: each session a self-update stopped is told (ADR 0048).
    if (settled.updated !== undefined) {
      void parts.update.tell(settled.updated, settled.told);
    }
    return settled;
  } catch (error) {
    state.lock.release();
    state.lock = null;
    throw error;
  }
};

// Bounded shutdown (ADR 0017). Idempotent: a signal and a caller can both ask for it. `shell` is
// stopped first so no operator command outlives the daemon (ADR 0026). The `setImmediate` lets
// whatever the stops above settled reach its handlers before the connections are torn down.
const stopDaemon = async (parts: Parts, state: DaemonState): Promise<void> => {
  if (state.stopped) return;
  state.stopped = true;
  // Only a daemon that owns the directory: a start that was refused stopped nothing.
  if (state.lock !== null) parts.update.recordStop();
  parts.pushes.stop();
  parts.services.processes.stop();
  parts.services.housekeeping.stop();
  // Halted, not stopped: a PR published while the agents wind down is still watched, and
  // `services.close` stops it before the database closes.
  parts.services.prPoller.halt();
  parts.services.delivery.stop();
  parts.services.holds.stop();
  parts.services.compacts.stop();
  parts.shell.stopAll();
  parts.transport.stop();
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
  await parts.control.close();
  await parts.supervisors.closeAll();
  // The unread seqs and lines a turn kept in memory (attention-row.ts) survive a stop or a self-update.
  parts.services.attention.flush();
  parts.services.close();
  state.lock?.release();
  state.lock = null;
};

const assemble = (parts: Parts): Daemon => {
  const { services, supervisors, transport, control, gate, agents, shell } = parts;
  const state: DaemonState = { lock: null, stopped: false };
  return {
    start: () => startDaemon(parts, state),
    stop: () => stopDaemon(parts, state),
    abandon: () => {
      shell.stopAll();
      supervisors.killAll();
      state.lock?.release();
      state.lock = null;
    },
    pairingUrl: gate.url,
    devices: services.devices.devices,
    removeDevice: revoker(services, () => transport, shell),
    status: transport.status,
    controlSocket: control.path,
    agents,
  };
};

const servicesOptions = (config: DaemonConfig): ServicesOptions => ({
  dataDir: config.dataDir,
  claudeDir: config.claudeDir,
  reposDir: config.reposDir,
  sharedFolder: `${config.home}/.flux/files`,
  ...(config.closeGraceMs === undefined ? {} : { closeGraceMs: config.closeGraceMs }),
  ...(config.lockFirst === undefined ? {} : { lockFirst: config.lockFirst }),
});

const env = (config: DaemonConfig) => ({
  relayUrl: config.relayUrl,
  dataDir: config.dataDir,
  daemonName: config.daemonName,
  pushSubject: config.pushSubject,
  claudeCommand: config.claudeCommand ?? 'claude',
});

// Events go to the notifier, then to every device, the live frame stamped `alert` when the
// notifier judged it worth a push (ADR 0042 § 13), so a device rings exactly when the box pushes.
// The operator holds (§ 5) read them next, for the turns that end a hold; then the router
// (ADR 0042 § 5), which emits its own `routed` events back through here;
// then the attention tracker (§ 17), so it reads an inbox the router has already written; then
// delivery (§ 7), which wakes managers from that inbox. Keep the router before delivery: a child's
// idle marks § 6's progress flush in the router, and delivery reads it on that same idle. The
// account usage files a `rate_limit` reading first, so a `session.account` frame for a `/login` it
// finds reaches the devices before the event they fold under that account; `restate` then puts the
// devices right after a reading it filed under no account. The PR poller (ADR 0045)
// learns of each published PR from them, and the managers' session waits (ADR 0046 § 1) last,
// once every other sink has read the event. Transport exists by the time anything emits.
const emitter =
  (
    notifier: Pick<Notifier, 'notify'>,
    transport: () => HostTransport,
    sinks: Pick<
      Services,
      | 'router'
      | 'attention'
      | 'accountUsage'
      | 'delivery'
      | 'holds'
      | 'prPoller'
      | 'waits'
      | 'sharedWriters'
    > & { update: Pick<DaemonUpdate, 'observe'> },
  ) =>
  (event: FluxEvent): void => {
    const restate = sinks.accountUsage.observe(event);
    // The push completes on its own; `notify` logs its failure, so nothing here awaits it.
    const { alert, sent } = notifier.notify(event);
    void sent;
    void transport().broadcast(alert ? { kind: 'event', event, alert } : { kind: 'event', event });
    restate();
    sinks.holds.observe(event);
    sinks.router.observe(event);
    sinks.attention.observe(event);
    sinks.delivery.observe(event);
    sinks.prPoller.observe(event);
    sinks.update.observe(event);
    sinks.waits.observe(event);
    sinks.sharedWriters.observe(event);
  };

// The three fan-out sinks the composition root wires once: logged events to devices + notifier, the
// session-less ephemeral broadcast, and the command runner (ADR 0026) that broadcasts through it.
// The context tracker (ADR 0042 § 20) sends its frames through the second, and the PR poller
// (ADR 0045) its `pr.changed` appends through the first.
const signals = (
  notifier: Pick<Notifier, 'notify' | 'push'>,
  transport: () => HostTransport,
  config: DaemonConfig,
  services: Pick<
    Services,
    | 'context'
    | 'router'
    | 'attention'
    | 'accountUsage'
    | 'delivery'
    | 'holds'
    | 'prPoller'
    | 'waits'
    | 'sharedWriters'
  > & { update: Pick<DaemonUpdate, 'observe'> },
) => {
  const { context, router, attention } = services;
  const emitEphemeral = (data: Ephemeral): void =>
    void transport().broadcast({ kind: 'ephemeral', data });
  const shell = createShellRunner({
    reposDir: config.reposDir,
    dataDir: config.dataDir,
    emitEphemeral,
  });
  const emit = emitter(notifier, transport, services);
  const gate = config.chainGate === undefined ? {} : { chainGate: config.chainGate };
  router.connect({ emit, push: notifier.push, ...gate });
  attention.connect({ emitEphemeral, ...gate });
  services.holds.connect({ push: notifier.push, changed: attention.treeChanged, ...gate });
  context.auto?.connect(gate);
  context.connect({ emitEphemeral, routeHigh: router.contextHigh });
  const read = config.claudeAccount;
  if (read !== undefined) services.accountUsage.connect({ read, emitEphemeral });
  services.prPoller.connect(emit);
  return { emit, emitEphemeral, shell };
};

// The session supervisor pool, with an optional close-grace override folded in (the object spread
// keeps `exactOptionalPropertyTypes` happy when the config leaves it unset). Each Claude spawn
// records its account (a no-op until `signals` connects the reader). Every agent exit reaches the
// self-update too, since the exit takes the session's tasks with it (ADR 0048), and the notifier,
// whose crash page reads it (crash-page.ts).
const buildSupervisors = (
  services: Services & { update: Pick<DaemonUpdate, 'exited'>; crashes: Notifier['exited'] },
  pool: ReturnType<typeof createAgentCommands>['pool'],
  emit: (event: FluxEvent) => void,
  emitEphemeral: (data: Ephemeral) => void,
  closeGraceMs: number | undefined,
): SupervisorPool => {
  const supervisors = createSupervisorPool({
    ...services,
    ...pool,
    router: {
      ...services.router,
      exited: (session, caused) => {
        services.router.exited(session, caused);
        services.update.exited(session, caused);
        services.crashes(session, caused);
      },
    },
    emit,
    emitEphemeral,
    claudeAccount: services.accountUsage.spawned,
    ...(closeGraceMs === undefined ? {} : { closeGraceMs }),
  });
  // The process registry samples while any session has a supervisor (ADR 0063 § 14).
  services.processes.connect({ emitEphemeral, active: supervisors.running });
  return supervisors;
};

interface ContextExtra {
  notifier: { vapidPublicKey: string };
  presence: Presence;
  pushes: PushSchedule;
  agents: HarnessKind[];
  supervisors: SupervisorPool;
  forget: (session: string) => void;
  revokeDevice: (deviceId: string) => Promise<void>;
  update: DaemonUpdate;
  shell: ShellRunner;
}

// The handler context (handler-context.ts): the stores plus the daemon-level services an RPC
// handler may touch. Built here so the composition root stays short.
const daemonContext = (services: Services, config: DaemonConfig, extra: ContextExtra) => ({
  ...services,
  daemonName: config.daemonName,
  home: config.home,
  vapidPublicKey: extra.notifier.vapidPublicKey,
  presence: extra.presence,
  pushes: extra.pushes,
  env: env(config),
  agents: extra.agents,
  supervisor: extra.supervisors.get,
  closeSupervisor: extra.supervisors.close,
  replyLapsed: extra.supervisors.replyLapsed,
  forgetAgentSession: extra.forget,
  revokeDevice: extra.revokeDevice,
  update: extra.update,
  shell: extra.shell,
  ...(config.chainGate === undefined ? {} : { chainGate: config.chainGate }),
});

// Delivery (ADR 0042 § 7) sends its wakes through the supervisors, which exist only then, and
// § 11's storm pushes through the notifier; a breaker moving a chip tells the tree rows.
const connectDelivery = (
  services: Pick<Services, 'delivery' | 'attention'>,
  sinks: Pick<Parameters<Services['delivery']['connect']>[0], 'emit' | 'supervisor' | 'push'>,
  config: Pick<DaemonConfig, 'chainGate'>,
): void => {
  const gated = config.chainGate === undefined ? {} : { chainGate: config.chainGate };
  services.delivery.connect({ ...sinks, treeChanged: services.attention.treeChanged, ...gated });
};

// A write into a session as the box (ADR 0048), an archived session left alone; and whether a
// write sent to it still waits for a turn.
const boxSessions = (services: Services, supervisors: () => SupervisorPool): BoxSessions => ({
  write: (session, text, from = 'other') => {
    const record = services.sessions.get(session);
    if (record.archived) return Promise.resolve();
    return supervisors().get(record).send(text, [], [], null, [], from);
  },
  pending: (session) => supervisors().get(services.sessions.get(session)).unconsumed(),
});

// The PR subscription's wakes (ADR 0063 § 7) are written as the `pr` source, an archived session
// left alone.
const connectPrWakes = (services: Services, supervisors: () => SupervisorPool): void => {
  const send = async (session: string, text: string): Promise<void> => {
    const record = services.sessions.get(session);
    if (!record.archived) await supervisors().get(record).send(text, [], [], null, [], 'pr');
  };
  services.prPoller.connectWake(send);
};

// The push schedule's limit the control handler reads (ADR 0061 § 1.4), and whether a push would
// be held now (ADR 0063 § 3).
const pushSlots = (pushes: Awaited<ReturnType<typeof openNotifier>>['pushes']) => ({
  pushSlot: pushes.pushSlot,
  pushHeld: pushes.holding,
});

export const createDaemon = async (config: DaemonConfig): Promise<Daemon> => {
  const { dataDir, relayUrl, pushSubject: subject } = config;
  const services = openServices(servicesOptions(config));
  const identity = await services.devices.identity();
  const gate = createPairingGate({ relayUrl, boxPub: identity.publicKey, ...services });
  const opened = await openNotifier(services, subject, () => supervisors, config.pushEvery);
  const { notifier, presence, pushes } = opened;
  const write = boxSessions(services, () => supervisors);
  const stop = (): Promise<void> => daemon.stop();
  const update = createUpdateService(config, () => transport, stop, write, config.update);
  const sinks = { ...services, update, crashes: notifier.exited, ...pushSlots(pushes) };
  const { emit, emitEphemeral, shell } = signals(notifier, () => transport, config, sinks);
  const control = attachControl({
    ...sinks,
    dataDir,
    supervisor: (record) => supervisors.get(record),
    emit,
    pairingUrl: gate.url,
    revokeDevice: revoker(services, () => transport, shell),
    // A getter for `ctx` (declared below), so the manager ops (ADR 0025) resolve it lazily.
    ctx: () => ctx,
  });
  const commands = createAgentCommands({ ...config, controlSocket: control.path });
  const { agents, pool, forget, prepare } = commands;
  const supervisors = buildSupervisors(sinks, pool, emit, emitEphemeral, config.closeGraceMs);
  connectDelivery(services, { emit, supervisor: supervisors.get, push: notifier.push }, config);
  connectPrWakes(services, () => supervisors);
  const ctx = daemonContext(services, config, {
    ...opened,
    agents,
    supervisors,
    forget,
    revokeDevice: revoker(services, () => transport, shell),
    update,
    shell,
  });
  const handlers = createRpcHandlers(ctx, emit);
  const transport = await connectRelay({
    relayUrl: config.relayUrl,
    identity,
    deviceByKey: services.devices.deviceByKey,
    pairingOpen: gate.open,
    handlers,
    onDeviceGone: shell.disconnect,
    onChannelGone: presence.gone,
  });
  const parts = { services, supervisors, transport, control, gate, agents, shell, update, pushes };
  const daemon = assemble({ ...parts, push: notifier.push, prepare });
  return daemon;
};
