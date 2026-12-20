#!/usr/bin/env node
import { guards } from '@flux/protocol';
import { createInterface } from 'node:readline';

import { DaemonError } from './daemon-error.ts';
import { runHelp } from './help/run-help.ts';
import { managerTools } from './manager-tools.ts';
import { mcpControl } from './mcp-control.ts';
import { mcpProgress } from './mcp-progress.ts';
import { prTools } from './pr-tools.ts';
import { reportTool } from './report-tool.ts';
import { runStopHook } from './report-gate/run-stop-hook.ts';

// The Flux MCP server (ADR 0008): a stdio JSON-RPC 2.0 server exposing flux_ask, flux_notify,
// flux_compact, flux_file_send (ADR 0036), flux_help and the PR tools flux_pr_status and
// flux_pr_wait (pr-tools.ts, ADR 0045) to the agent. All but flux_help forward to
// the daemon over the control socket; flux_help answers LOCALLY from the bundled manual
// (help/manual.ts) with no round-trip. A call the client cancels (MCP `notifications/cancelled`)
// gets no response; flux_ask's, a PR tool's or the manager tool flux_session_wait's also drops its
// control connection, so the daemon's side ends too (the ask settles as aborted, the wait stops).
// A daemon restart under a call is told apart from a refusal (control-lost.ts): the waits reconnect
// and carry on (wait-again.ts), any other tool says the call may not have completed.
// Spawned by the agent per session with FLUX_CONTROL_SOCKET and FLUX_SESSION in env. Started
// with --manager it serves the manager tools instead (manager-tools.ts, ADR 0025): one file
// carries both servers so a release needs no extra asset.
// Started with --managed (a session with a parent) its floor also lists flux_report (ADR 0063 § 4).
// Started with --stop-hook it is instead the report gate's Stop hook (ADR 0042 § 19,
// report-gate/run-stop-hook.ts), run once per stop and exiting.

const { isString, isRecord, isArrayOf, isOneOf } = guards;

const socketPath = process.env['FLUX_CONTROL_SOCKET'] ?? '';
const session = process.env['FLUX_SESSION'] ?? '';
const manager = process.argv.slice(2).includes('--manager');
// A `chain` manager (ADR 0042 § 3): no flux_ask on the floor, and its manager tools' chain params.
const chain = process.argv.slice(2).includes('--chain');
// The operator's ask-tool switch off (create-mcp-config.ts): no flux_ask on the floor either.
const noAsk = process.argv.slice(2).includes('--no-ask');
// A session with a manager (ADR 0063 § 4): the floor gains flux_report (create-mcp-config.ts).
const managed = process.argv.slice(2).includes('--managed');
const control = mcpControl(socketPath);

const floorTools = [
  {
    name: 'flux_ask',
    description:
      'Ask the operator a question and wait for the answer. Use it for any material decision instead of guessing. A managing session that opened yours may answer instead of the operator; the result then starts by saying so. Returns the answer text, or an empty string if nobody answered in time.',
    inputSchema: {
      type: 'object',
      properties: {
        question: {
          type: 'string',
          description: 'The question, with enough context to answer from a phone.',
        },
        options: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional short answers to offer.',
        },
      },
      required: ['question'],
    },
  },
  {
    name: 'flux_notify',
    description:
      'Tell the operator something without waiting: progress (info), that the task is finished (done), or that you are stuck (blocked).',
    inputSchema: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'One or two sentences.' },
        level: { type: 'string', enum: ['info', 'done', 'blocked'] },
        push: {
          type: 'boolean',
          description:
            "Push this to the operator's phone; without it, it goes to the feed only. For a showstopper that has had no response. Held in quiet hours or a mute; never sent from a session with a manager. At most one per 5 minutes.",
        },
        urgent: {
          type: 'boolean',
          description:
            'Only with blocked, for something that cannot wait, such as a production outage: pushes even in quiet hours. Never for routine blocks.',
        },
      },
      required: ['summary', 'level'],
    },
  },
  {
    name: 'flux_compact',
    description:
      'Compact your own context at a clean boundary between large phases of work. Returns immediately; the compaction runs after the current turn ends. CALL THIS LAST IN YOUR TURN — do nothing after it — or the queued compaction runs before you finish what you are doing.',
    inputSchema: {
      type: 'object',
      properties: {
        focus: {
          type: 'string',
          description: 'Optional instruction passed to /compact, e.g. what to preserve.',
        },
      },
    },
  },
  {
    name: 'flux_file_send',
    description:
      'Offer the operator a file to download on their phone or laptop, from the chat. The file is copied at the call, so later edits do not change what they get. Use it for a deliverable they asked for (a report, an export, an image), not for every file you touch. Any regular file you can read, up to 50 MiB.',
    inputSchema: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'The file, absolute or relative to the working directory.',
        },
        note: {
          type: 'string',
          description: 'Optional one line shown with the file, e.g. what it is.',
        },
      },
      required: ['path'],
    },
  },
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

// What the agent reads back from flux_file_send: the stored name and size, so it can tell the
// operator what to look for in the chat.
const offered = (result: unknown): string => {
  const file = isRecord(result) ? result['attachment'] : undefined;
  if (!isRecord(file) || !isString(file['name'])) return 'Offered the file to the operator.';
  const size = typeof file['size'] === 'number' ? `, ${String(file['size'])} bytes` : '';
  return `Offered ${file['name']}${size} to the operator; it is in the chat to download.`;
};

// What the agent reads back from flux_ask: the answer, prefixed when a manager session gave it
// (ADR 0042 § 9) so the agent never mistakes it for the operator's own word.
const answered = (result: unknown): string => {
  if (!isRecord(result) || !isString(result['answer'])) return '';
  const by = result['manager'];
  if (!isString(by)) return result['answer'];
  return `Answered by manager session ${by}, not the operator: ${result['answer']}`;
};

// `signal` aborts when the client cancels the call. flux_ask and the PR tools pass it on, so the
// daemon's side ends too: the ask settles as aborted, the wait stops.
const callFloorTool = async (
  name: unknown,
  args: unknown,
  signal?: AbortSignal,
): Promise<string> => {
  const input = isRecord(args) ? args : {};
  if (name === 'flux_ask' && isString(input['question'])) {
    const options = isArrayOf(input['options'], isString) ? { options: input['options'] } : {};
    return answered(
      await control({ type: 'ask', session, question: input['question'], ...options }, signal),
    );
  }
  if (name === 'flux_notify' && isString(input['summary'])) {
    const level = isOneOf(input['level'], ['info', 'done', 'blocked']) ? input['level'] : 'info';
    const urgent = input['urgent'] === true ? { urgent: true } : {};
    const push = input['push'] === true ? { push: true } : {};
    await control({
      type: 'notify',
      session,
      summary: input['summary'],
      level,
      ...urgent,
      ...push,
    });
    return 'noted';
  }
  if (name === 'flux_compact') {
    const focus =
      isString(input['focus']) && input['focus'] !== '' ? { focus: input['focus'] } : {};
    await control({ type: 'compact', session, ...focus });
    return 'Compaction queued; it runs after this turn ends. This must be the last action in your turn.';
  }
  if (name === 'flux_file_send') {
    const path = input['path'];
    if (!isString(path) || path === '') throw new DaemonError('bad_params', 'path is required');
    const note = isString(input['note']) ? { note: input['note'] } : {};
    return offered(await control({ type: 'offer', session, path, ...note }));
  }
  if (name === reportTool.definition.name && managed)
    return reportTool.call(control, session)(input);
  if (isString(name) && prTools.names.includes(name))
    return prTools.call(control, session)(name, input, signal);
  // Answered locally from the bundled manual: no control-socket round-trip, no daemon needed.
  if (name === 'flux_help') {
    return runHelp(isString(input['query']) ? input['query'] : '');
  }
  throw new DaemonError('bad_params', `unknown tool ${String(name)}`);
};

const asking = chain || noAsk ? floorTools.filter((t) => t.name !== 'flux_ask') : floorTools;
const floor = managed ? [...asking, reportTool.definition] : asking;
const tools = manager ? managerTools.listed(chain) : floor;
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
// (serve), but that is not a cancel: a call that still completes, such as a flux_notify that takes
// no signal, is answered, as is one that fails otherwise; only one the abort ended as cancelled
// (mcp-control.ts, wait-again.ts) is not.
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

if (process.argv.includes('--stop-hook')) await runStopHook(process.argv.slice(2));
else serve();
