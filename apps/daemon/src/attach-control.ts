import { join } from 'node:path';

import type { ControlHandlerOptions } from './create-control-handler.ts';
import { createControlHandler } from './create-control-handler.ts';
import type { ControlSocket } from './create-control-socket.ts';
import { createControlSocket } from './create-control-socket.ts';
import { createManagerOps } from './create-manager-ops.ts';
import type { PrControlOptions } from './pr-control.ts';
import { prControl } from './pr-control.ts';
import type { HandlerContext } from './handler-context.ts';
import type { ReuseSources } from './manager/reuse-ops.ts';
import { reuseOps } from './manager/reuse-ops.ts';
import { scriptSend } from './script-send.ts';
import { scriptSessions } from './script-sessions.ts';
import { scriptWait } from './script-wait.ts';

// Wires the control socket (ADR 0008) to its handler at `<dataDir>/control.sock`. The manager ops
// (ADR 0025) are built here from a lazy `ctx` getter, so the composition root can wire the socket
// before the handler context exists (create-daemon.ts). flux_pr's `pr.status` (ADR 0063 § 7) goes
// straight to pr-control.ts: it reads only the PR poller and the log.
// A local script's `script.send` (ADR 0059) goes to script-send.ts, and its read-only
// `script.wait` and `script.sessions` (`flux send --wait`, `flux sessions`) to script-wait.ts and
// script-sessions.ts. Each counts as the operator being active (ADR 0060 § 2.1).

export interface AttachedControl extends ControlSocket {
  path: string;
}

export interface AttachControlOptions extends Omit<
  ControlHandlerOptions,
  | 'openSession'
  | 'archiveSession'
  | 'clearSession'
  | 'unarchiveSession'
  | 'unfinished'
  | 'renameSession'
  | 'getAgents'
  | 'chainOpen'
  | 'resolveRepo'
> {
  dataDir: string;
  ctx: () => HandlerContext;
  prPoller: PrControlOptions['prPoller'] & ReuseSources['prPoller'];
}

export const attachControl = (options: AttachControlOptions): AttachedControl => {
  const { dataDir, ctx, prPoller, ...handler } = options;
  const path = join(dataDir, 'control.sock');
  const managerOps = createManagerOps(ctx, options.emit);
  // Builder reuse (ADR 0063 § 13) reads the worktree and the PRs, and re-watches them on a revive.
  const reuse = reuseOps({
    git: () => ctx().git,
    log: options.log,
    prPoller,
    unarchive: managerOps.unarchiveSession,
  });
  const managed = { ...handler, ...managerOps, ...reuse };
  const handle = createControlHandler(managed);
  const prs = { prPoller, log: options.log };
  const socket = createControlSocket({
    path,
    // Async, so a refusal (an unknown session) is a reply, not a throw out of the socket.
    handle: async (request, signal) => {
      if (request.type === 'pr.status') {
        // An unknown session is refused, not quietly given nothing.
        options.sessions.get(request.session);
        return prControl.status(prs, request, signal);
      }
      if (request.type === 'script.send') return scriptSend.send(options, request);
      if (request.type === 'script.wait') return scriptWait.wait(managed, request, signal);
      if (request.type === 'script.sessions') return scriptSessions.list(options, request);
      return handle(request);
    },
  });
  return { path, ...socket };
};
