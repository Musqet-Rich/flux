#!/usr/bin/env node
import { guards } from '@flux/protocol';
import { createInterface } from 'node:readline';

import { DaemonError } from './daemon-error.ts';
import { runHelp } from './help/run-help.ts';
import { managerTools } from './manager-tools.ts';
import { mcpControl } from './mcp-control.ts';
import { mcpProgress } from './mcp-progress.ts';
import { prTools } from './pr-tools.ts';
import { runAgentHook } from './run-agent-hook.ts';
import { tierTools } from './tier-tools.ts';

// The Flux MCP server (ADR 0008): a stdio JSON-RPC 2.0 server exposing flux_help and flux_pr
// (pr-tools.ts, ADR 0063 § 7) to the agent, with the tier's own tools (tier-tools.ts). All but
// flux_help forward to the daemon over the control socket; flux_help answers LOCALLY from the
// bundled manual (help/manual.ts) with no round-trip. A call the client cancels (MCP
// `notifications/cancelled`) gets no response; flux_pr's also drops its control connection, so the
// daemon's side ends too (the wait for a first read stops). A daemon restart under a
// call is told apart from a refusal (control-lost.ts): the tool says the call may not have
// completed. Spawned by the agent per session with FLUX_CONTROL_SOCKET and FLUX_SESSION in env.
// Started with --manager it serves the manager tools instead (manager-tools.ts, ADR 0025): one file
// carries both servers so a release needs no extra asset.
// Started with --managed (a session with a parent) its floor also lists flux_report (ADR 0063 § 4);
// without it, a top-level session's, flux_choices and flux_push (§ 3) instead (tier-tools.ts).
// Started with --stop-hook it is instead the report gate's Stop hook (ADR 0063 § 4.1,
// report-gate/run-stop-hook.ts), run once per stop and exiting; with --tool-hook, the compaction
// guard's PreToolUse hook (§ 6.5, compaction-guard/run-tool-hook.ts), run once per tool call.

const { isString, isRecord } = guards;

const compactRemoved =
  'flux_compact was removed in Flux 2.0: Flux compacts your context itself at the end of a turn. When it warns you, save your notes to .flux/state.md and finish your turn as usual.';

// Removed in 2.0 (ADR 0063 § 12.2): named with what replaces it for this session's tier. A harness
// refuses an unlisted name itself, so these are reached only by a client that passes it through.
const tellReport = 'end your turn with flux_report';
const tellReply = 'ask in your reply, and call flux_push only if you need the operator now';
const removedTool = (name: unknown, managed: boolean): string | null =>
  name === 'flux_ask' || name === 'flux_notify'
    ? `${name} was removed in Flux 2.0: ${managed ? tellReport : tellReply}.`
    : null;

const socketPath = process.env['FLUX_CONTROL_SOCKET'] ?? '';
const session = process.env['FLUX_SESSION'] ?? '';
const manager = process.argv.slice(2).includes('--manager');
// A session with a manager (ADR 0063 § 4): the floor gains flux_report (create-mcp-config.ts).
const managed = process.argv.slice(2).includes('--managed');
const control = mcpControl(socketPath);

const floorTools = [
  {
    name: 'flux_help',
    description:
      'Look something up in the flux operator manual and get back just the relevant slice, so you need not hold the whole manual in context. Answers locally and instantly. Omit the query for an overview and the list of topics; ask for "what\'s new" for recent changes.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: "What to look up, e.g. 'how do I pair a device'.",
        },
      },
    },
  },
  ...prTools.definitions,
];

// `signal` aborts when the client cancels the call. The PR tools pass it on, so the daemon's side
// ends too: the wait stops.
const callFloorTool = async (
  name: unknown,
  args: unknown,
  signal?: AbortSignal,
): Promise<string> => {
  const input = isRecord(args) ? args : {};
  // Removed in 2.0 (ADR 0063 § 6.1): the daemon compacts, so an agent on an old prompt is told why.
  if (name === 'flux_compact') throw new DaemonError('bad_params', compactRemoved);
  const removed = removedTool(name, managed);
  if (removed !== null) throw new DaemonError('bad_params', removed);
  const tiered = tierTools.call(control, session, managed)(name, input);
  if (tiered !== null) return tiered;
  if (isString(name) && prTools.names.includes(name))
    return prTools.call(control, session)(name, input, signal);
  // Answered locally from the bundled manual: no control-socket round-trip, no daemon needed.
  if (name === 'flux_help') {
    return runHelp(isString(input['query']) ? input['query'] : '');
  }
  throw new DaemonError('bad_params', `unknown tool ${String(name)}`);
};

const floor = [...floorTools, ...tierTools.listed(managed)];
const tools = manager ? managerTools.tools : floor;
const callTool: (name: unknown, args: unknown, signal?: AbortSignal) => Promise<string> = manager
  ? managerTools.callTool(control, session)
  : callFloorTool;

const writeOut = (line: string): void => {
  process.stdout.write(line);
};

const respond = (id: unknown, body: Record<string, unknown>): void => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, ...body })}\n`);
};

const simple: Record<string, () => unknown> = {
  initialize: () => ({
    protocolVersion: '2024-11-05',
    capabilities: { tools: {} },
    serverInfo: { name: manager ? 'flux-manager' : 'flux', version: '1' },
  }),
  ping: () => ({}),
  'tools/list': () => ({ tools }),
};

// Calls in flight by request id, so the client's `notifications/cancelled` (MCP) can abort one.
// A cancelled call gets no response, as the MCP spec asks. Stdin closing aborts every call too
// (serve), but that is not a cancel: a call that still completes, such as a flux_report that takes
// no signal, is answered, as is one that fails otherwise; only one the abort ended as cancelled
// (mcp-control.ts) is not.
const cancelled = (error: unknown): boolean =>
  error instanceof DaemonError && error.code === 'internal' && error.message === 'cancelled';

interface Inflight {
  readonly abort: AbortController;
  cancelled: boolean;
}
const inflight = new Map<unknown, Inflight>();

const callAndRespond = async (id: unknown, params: Record<string, unknown>): Promise<void> => {
  const call: Inflight = { abort: new AbortController(), cancelled: false };
  inflight.set(id, call);
  // A heartbeat while it runs, so the client's idle timeout does not cut it off (mcp-progress.ts).
  const stop = mcpProgress.start(params, writeOut, call.abort.signal);
  let body: Record<string, unknown>;
  let cutOff = false;
  try {
    const text = await callTool(params['name'], params['arguments'], call.abort.signal);
    body = { result: { content: [{ type: 'text', text }] } };
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    body = { result: { content: [{ type: 'text', text }], isError: true } };
    cutOff = call.abort.signal.aborted && cancelled(error);
  } finally {
    stop();
  }
  if (inflight.get(id) === call) inflight.delete(id);
  if (!call.cancelled && !cutOff) respond(id, body);
};

const handle = async (message: Record<string, unknown>): Promise<void> => {
  const id = message['id'];
  const method = message['method'];
  const params = isRecord(message['params']) ? message['params'] : {};
  if (method === 'tools/call') {
    await callAndRespond(id, params);
    return;
  }
  if (method === 'notifications/cancelled') {
    const call = inflight.get(params['requestId']);
    if (call !== undefined) {
      call.cancelled = true;
      call.abort.abort();
    }
    return;
  }
  const answer = isString(method) ? simple[method] : undefined;
  if (answer !== undefined) respond(id, { result: answer() });
  // Notifications (no id) are silently accepted; unknown requests get the standard error.
  else if (id !== undefined) respond(id, { error: { code: -32601, message: 'method not found' } });
};

// The agent gone (stdin closed) ends every call in flight, so a wait carried across a restart does
// not keep this process alive, retrying for a client that is no longer there. A call that completes
// regardless is still answered on stdout, for a client that closed stdin but reads on.
const serve = (): void => {
  const lines = createInterface({ input: process.stdin });
  // A reply written after the agent went (its read end closed) fails with EPIPE; with no reader
  // left it is dropped, not an unhandled error that crashes the process.
  process.stdout.on('error', () => {});
  lines.on('close', () => {
    for (const call of inflight.values()) call.abort.abort();
  });
  lines.on('line', (line) => {
    if (line.trim() === '') return;
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (isRecord(message)) void handle(message);
  });
};

const hook = runAgentHook(process.argv.slice(2));
if (hook === null) serve();
else await hook;
