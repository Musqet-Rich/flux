import type { Device, FluxSettings, RpcMethods, Settings } from '@flux/protocol';

import { chainAgentsPatch } from './chain-agents-patch.ts';
import { chainGate } from './chain-gate.ts';
import type { Peer } from './create-device-channels.ts';
import { DaemonError } from './daemon-error.ts';
import type { SpendHandlers } from './create-spend-handlers.ts';
import { createSpendHandlers } from './create-spend-handlers.ts';
import type { HandlerContext } from './handler-context.ts';
import type { ManualHandlers } from './help/create-manual-handlers.ts';
import { createManualHandlers } from './help/create-manual-handlers.ts';

// Device and settings methods of protocol.md § 7 (prd.md P2: pair a second device, revoke a
// device, edit the box-side and harness config from the PWA), with the Spend page's, whose stop
// line is a display setting (create-spend-handlers.ts), and the manual the Help page shows.

export type SettingsHandlers = Pick<
  {
    [M in keyof RpcMethods]: (
      params: RpcMethods[M]['params'],
      peer: Peer,
    ) => Promise<RpcMethods[M]['result']>;
  },
  'devices.list' | 'devices.remove' | 'settings.get' | 'settings.set'
>;

const listDevices = (ctx: HandlerContext, peer: Peer): Device[] =>
  ctx.devices.devices().map((d) => {
    const { deviceId, name, pairedAt } = d;
    const device: Device = {
      deviceId,
      name,
      pairedAt,
      current: deviceId === peer.device?.deviceId,
    };
    if (d.lastSeenAt !== null) device.lastSeenAt = d.lastSeenAt;
    return device;
  });

const readSettings = async (ctx: HandlerContext): Promise<Settings> => ({
  // `routing` (ADR 0042 § 15) likewise only once `chain` can be set.
  flux: {
    ...ctx.settings.get(),
    ...(chainGate.open(ctx) ? { routing: ctx.settings.getRouting() } : {}),
  },
  env: ctx.env,
  harnessConfig: await ctx.harnessConfig.read(),
  agents: ctx.settings.getAgents(),
  // Sent only once `chain` can be set (ADR 0042 § 1), so with the gate off the result is unchanged.
  ...(chainGate.open(ctx) ? { chainAgents: ctx.settings.getChainAgents() } : {}),
});

// The routing kill switch (ADR 0042 § 15), refused while the chain gate is closed. A change is
// saved, then the router acts on it: off escalates and drops what the inboxes hold.
const setRouting = (ctx: HandlerContext, on: boolean | undefined): void => {
  if (on === undefined || on === ctx.settings.getRouting()) return;
  ctx.settings.setRouting(on);
  ctx.router?.switched(on);
  ctx.delivery?.switched();
  ctx.holds?.switched(on);
};

// A threshold that moved re-levels every session at once (ADR 0042 § 20), silently: the
// operator just made the change, so nothing is pushed for it.
const setFlux = (ctx: HandlerContext, patch: Partial<FluxSettings>): void => {
  const { routing, ...rest } = patch;
  const before = ctx.settings.get();
  const after = ctx.settings.set(rest);
  setRouting(ctx, routing);
  if (
    before.contextHighTokens !== after.contextHighTokens ||
    before.contextRedTokens !== after.contextRedTokens
  ) {
    ctx.context.relevelAll();
  }
};

export const createSettingsHandlers = (
  ctx: HandlerContext,
): SettingsHandlers & SpendHandlers & ManualHandlers => ({
  ...createSpendHandlers(ctx),
  ...createManualHandlers(),
  'devices.list': (_p, peer) => Promise.resolve(listDevices(ctx, peer)),
  'devices.remove': async (p) => {
    if (ctx.devices.devices().every((d) => d.deviceId !== p.deviceId)) {
      throw new DaemonError('not_found', `no device ${p.deviceId}`);
    }
    await ctx.revokeDevice(p.deviceId);
    return {};
  },
  'settings.get': () => readSettings(ctx),
  'settings.set': async (p) => {
    // Both halves are checked before either is written, and the files go first: a failed file
    // write then leaves the database untouched too.
    if (p.harnessConfig !== undefined) ctx.harnessConfig.check(p.harnessConfig);
    if (p.flux !== undefined) ctx.settings.check(p.flux);
    if (p.flux?.routing !== undefined && !chainGate.open(ctx)) {
      throw new DaemonError('bad_params', 'routing is not available yet');
    }
    const harness = p.flux?.defaultHarness;
    if (harness !== undefined && !ctx.agents.includes(harness)) {
      throw new DaemonError('agent_unavailable', `${harness} is not installed on the box`);
    }
    const chainAgents = chainAgentsPatch(ctx, p);
    if (p.harnessConfig !== undefined) await ctx.harnessConfig.write(p.harnessConfig);
    if (p.flux !== undefined) setFlux(ctx, p.flux);
    // The protocol guard has already rejected a blank or duplicate Agent name as `bad_params`.
    if (p.agents !== undefined) ctx.settings.setAgents(p.agents);
    if (chainAgents !== undefined) ctx.settings.setChainAgents(chainAgents);
    return readSettings(ctx);
  },
});
