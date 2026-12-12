import { join } from 'node:path';

import type { ControlHandlerOptions } from './create-control-handler.ts';
import { createControlHandler } from './create-control-handler.ts';
import type { ControlSocket } from './create-control-socket.ts';
import { createControlSocket } from './create-control-socket.ts';
import { createManagerOps } from './create-manager-ops.ts';
import type { PrWakes } from './create-pr-wakes.ts';
import type { PrControlOptions } from './pr-control.ts';
import { prControl } from './pr-control.ts';
import type { HandlerContext } from './handler-context.ts';
import { scriptSend } from './script-send.ts';
import { scriptSessions } from './script-sessions.ts';
import { scriptWait } from './script-wait.ts';

// Wires the control socket (ADR 0008) to its handler at `<dataDir>/control.sock`. The manager ops
// (ADR 0025) are built here from a lazy `ctx` getter, so the composition root can wire the socket
// before the handler context exists (create-daemon.ts). The PR tools' verbs (`pr.status`,
// `pr.wait`, ADR 0045) go straight to pr-control.ts: they read only the PR poller and the log. A
// background `pr.wait` (ADR 0058) goes to the daemon's kept waits (create-pr-wakes.ts) instead.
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
  | 'renameSession'
  | 'getAgents'
  | 'chainOpen'
  | 'resolveRepo'
> {
  dataDir: string;
  ctx: () => HandlerContext;
  prPoller: PrControlOptions['prPoller'];
  prWakes: Pick<PrWakes, 'start'>;
  // The push schedule hears of each script verb (ADR 0060 § 2.1).
  scripted?: () => void;
}

export const attachControl = (options: AttachControlOptions): AttachedControl => {
  const { dataDir, ctx, prPoller, prWakes, scripted, ...handler } = options;
  const path = join(dataDir, 'control.sock');
  const managerOps = createManagerOps(ctx, options.emit);
  const managed = { ...handler, ...managerOps };
  const handle = createControlHandler(managed);
  const prs = { prPoller, log: options.log, booted: Date.now() };
  const socket = createControlSocket({
    path,
    // Async, so a refusal (an unknown session) is a reply, not a throw out of the socket.
    handle: async (request, signal) => {
      if (request.type === 'pr.status' || request.type === 'pr.wait') {
        // An unknown session is refused, not quietly given nothing.
        options.sessions.get(request.session);
        if (request.type === 'pr.status') return prControl.status(prs, request, signal);
        return request.background === true
          ? prWakes.start(request)
          : prControl.wait(prs, request, signal);
      }
      // A local script is the operator at the box (ADR 0060 § 2.1).
      if (request.type.startsWith('script.')) scripted?.();
      if (request.type === 'script.send') return scriptSend.send(options, request);
      if (request.type === 'script.wait') return scriptWait.wait(managed, request, signal);
      if (request.type === 'script.sessions') return scriptSessions.list(options, request);
      return handle(request, signal);
    },
  });
  return { path, ...socket };
};
