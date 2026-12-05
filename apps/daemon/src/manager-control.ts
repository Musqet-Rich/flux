import { clipLine } from './clip-line.ts';
import type { ControlRequest } from './create-control-socket.ts';
import { DaemonError } from './daemon-error.ts';
import { chainBroadcast } from './manager/chain-broadcast.ts';
import { chainEvents } from './manager/chain-events.ts';
import { chainScope } from './manager/chain-scope.ts';
import { makeAudit } from './manager/make-audit.ts';
import { managerRefusals } from './manager/manager-refusals.ts';
import { managerVerbs } from './manager/manager-verbs.ts';
import type { ManagerControlOptions, ManagerRequest } from './manager/manager-types.ts';

export type { ManagerControlOptions, ManagerRequest } from './manager/manager-types.ts';

// The manager surface (ADR 0025): a session marked `manager` may list / open / send / close / read
// OTHER sessions, answer the open asks of sessions it opened (ADR 0042 § 9, manager-asks.ts), and
// rename its own children (manager/rename-target.ts).
// Every verb is authorised against the CALLER's persisted `manager` flag (§5), so a hand-crafted
// control frame from a non-manager is rejected even though the socket is local. The
// four mutating verbs are audited to the TARGET session's log as `manager.acted` (§4); `list` is
// read-only and not audited. Lifecycle is not duplicated here: open and close call the same ops the
// RPC session-handlers use. An answer is audited as `manager.answered`, by the ask's own handler
// once the answer is logged (create-control-handler.ts), and a rename by the `by` on its
// `session.renamed`. Each verb lives in ./manager/.

const isManagerRequest = (request: ControlRequest): request is ManagerRequest =>
  request.type === 'sessions.list' ||
  request.type === 'session.open' ||
  request.type === 'session.send' ||
  request.type === 'session.close' ||
  request.type === 'session.rename' ||
  request.type === 'session.read' ||
  request.type === 'session.wait' ||
  request.type === 'session.answer' ||
  request.type === 'events.read' ||
  request.type === 'session.broadcast';

// Authorise, then dispatch. `caller` is looked up by its session id (its FLUX_SESSION): a session
// the store does not know, or one whose persisted `manager` flag is not true, is refused (§5).
// `signal` aborts when the caller's connection goes (an MCP cancel); only a wait listens to it.
const handleManagerRequest = async (
  options: ManagerControlOptions,
  request: ManagerRequest,
  signal?: AbortSignal,
): Promise<unknown> => {
  const caller = options.sessions.get(request.session);
  if (caller.manager !== true) {
    throw new DaemonError('bad_params', `session ${request.session} is not a manager`);
  }
  const audit = makeAudit(options, request.session);
  if (request.type === 'sessions.list') return managerVerbs.list(options, caller, request);
  if (request.type === 'events.read') return chainEvents(options, caller, request);
  // Each target is a whole `session.send` back through this handler (manager-broadcast.ts).
  if (request.type === 'session.broadcast') {
    return chainBroadcast(options, caller, request, (send) => handleManagerRequest(options, send));
  }
  managerRefusals.inSequence(options, caller, request.type);
  if (request.type === 'session.open') return managerVerbs.open(options, request, audit);
  if (request.target === request.session) {
    throw new DaemonError('bad_params', 'a manager cannot target its own session');
  }
  const target = options.sessions.get(request.target);
  // Before the chain scope: a rename reaches only the caller's children, narrower than any scope.
  if (request.type === 'session.rename') return managerVerbs.rename(options, request, target);
  // A `chain` manager reaches only its subtree (ADR 0042 § 2); a plain one is not narrowed.
  chainScope.refuse(options.sessions, caller, target, request.type);
  managerRefusals.operatorActive(options, request.session, target, request.type);
  if (request.type === 'session.send') return managerVerbs.send(options, request, target, audit);
  if (request.type === 'session.close')
    return managerVerbs.close(options, target, audit, request.session);
  if (request.type === 'session.answer') {
    return managerVerbs.answer(options, request, caller, target);
  }
  // Read-only and not audited, like the list: a manager may wait on a session many times.
  if (request.type === 'session.wait') return managerVerbs.wait(options, request, target, signal);
  return managerVerbs.read(options, request, target, audit);
};

// One value export per file (engineering.md § Code style): the guard and the handler as one object.
export const managerControl: {
  is: typeof isManagerRequest;
  handle: typeof handleManagerRequest;
  clip: typeof clipLine;
} = { is: isManagerRequest, handle: handleManagerRequest, clip: clipLine };
