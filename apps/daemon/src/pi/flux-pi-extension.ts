import { connect } from 'node:net';

import { prTools } from '../pr-tools.ts';

// The Flux tools for pi (ADR 0016): pi has no MCP client, so flux_ask, flux_notify,
// flux_file_send (ADR 0036) and the PR tools flux_pr_status and flux_pr_wait (ADR 0045) are a pi
// extension loaded with `--extension`. Each call goes to the daemon over the control socket exactly
// as flux-mcp.ts does. pi loads the built file through jiti from the daemon's dist directory,
// outside any workspace resolution, so the build bundles what it imports into this one file
// (tsdown.config.ts; test/built-daemon.test.ts checks no import survives).

interface ToolResult {
  content: { type: 'text'; text: string }[];
  details: Record<string, never>;
}

interface ToolDefinition {
  name: string;
  label: string;
  description: string;
  promptSnippet: string;
  promptGuidelines: string[];
  parameters: Record<string, unknown>;
  // pi aborts `signal` on `{"type":"abort"}`; a waiting flux_ask must let go of the socket then.
  execute: (
    toolCallId: string,
    params: Record<string, unknown>,
    signal?: AbortSignal,
  ) => Promise<ToolResult>;
}

// The slice of pi's ExtensionAPI this file uses; pi's own types are not a daemon dependency.
export interface PiExtensionApi {
  registerTool: (definition: ToolDefinition) => void;
}

// Read per call rather than at load: pi loads the extension once, before the session exists
// in every mode, and the daemon sets both for the process it spawns.
const socketPath = (): string => process.env['FLUX_CONTROL_SOCKET'] ?? '';
const session = (): string => process.env['FLUX_SESSION'] ?? '';

// Thrown from execute: pi reports a thrown error to the model as a failed tool call.
class FluxPiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FluxPiError';
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

// The daemon's one reply line: the result, or the reason it said no.
const readReply = (line: string): { ok: true; result: unknown } | { ok: false; error: string } => {
  let reply: unknown;
  try {
    reply = JSON.parse(line);
  } catch {
    return { ok: false, error: 'flux daemon sent an unreadable reply' };
  }
  if (isRecord(reply) && reply['ok'] === true) return { ok: true, result: reply['result'] };
  const error =
    isRecord(reply) && typeof reply['error'] === 'string' ? reply['error'] : 'bad reply';
  return { ok: false, error };
};

// One connection per call, one line back, accumulated by hand (see flux-mcp.ts for why).
const exchange = (request: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const client = connect(socketPath());
    let buffer = '';
    let settled = false;
    // A settled call stops listening, so calls on one turn's signal do not pile listeners on it.
    const settle = (outcome: () => void): void => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', hangUp);
      client.end();
      outcome();
    };
    const fail = (message: string): void => {
      settle(() => {
        reject(new FluxPiError(message));
      });
    };
    // Hanging up is what tells the daemon the call is over (an ask settles as aborted, a PR wait
    // ends).
    const hangUp = (): void => {
      client.destroy();
      fail('aborted by the operator');
    };
    client.on('error', (error) => {
      fail(`flux daemon unreachable: ${error.message}`);
    });
    signal?.addEventListener('abort', hangUp, { once: true });
    client.on('connect', () => {
      client.write(`${JSON.stringify(request)}\n`);
    });
    client.on('data', (chunk: Buffer) => {
      buffer += chunk.toString();
      const end = buffer.indexOf('\n');
      if (end === -1) return;
      const reply = readReply(buffer.slice(0, end));
      if (reply.ok) {
        settle(() => {
          resolve(reply.result);
        });
      } else fail(reply.error);
    });
    client.on('close', () => {
      fail('flux daemon closed without replying');
    });
  });

// pi may hand over a signal already aborted, whose listener would never fire: fail without asking.
const control = (request: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> =>
  signal?.aborted === true
    ? Promise.reject(new FluxPiError('aborted by the operator'))
    : exchange(request, signal);

const text = (value: string): ToolResult => ({
  content: [{ type: 'text', text: value }],
  details: {},
});

// The answer as the model reads it, prefixed when a manager session gave it (ADR 0042 § 9), as
// flux-mcp.ts does.
const answered = (result: unknown): string => {
  if (!isRecord(result) || typeof result['answer'] !== 'string') return '';
  const by = result['manager'];
  if (typeof by !== 'string') return result['answer'];
  return `Answered by manager session ${by}, not the operator: ${result['answer']}`;
};

const ask = async (params: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult> => {
  const question = params['question'];
  if (typeof question !== 'string') throw new FluxPiError('question is required');
  const options = params['options'];
  const result = await control(
    {
      type: 'ask',
      session: session(),
      question,
      ...(Array.isArray(options) && options.every((o) => typeof o === 'string') ? { options } : {}),
    },
    signal,
  );
  return text(answered(result));
};

const notify = async (params: Record<string, unknown>): Promise<ToolResult> => {
  const summary = params['summary'];
  if (typeof summary !== 'string') throw new FluxPiError('summary is required');
  const level = params['level'];
  await control({
    type: 'notify',
    session: session(),
    summary,
    level: level === 'done' || level === 'blocked' ? level : 'info',
  });
  return text('noted');
};

const fileSend = async (params: Record<string, unknown>): Promise<ToolResult> => {
  const path = params['path'];
  if (typeof path !== 'string' || path === '') throw new FluxPiError('path is required');
  const note = params['note'];
  const result = await control({
    type: 'offer',
    session: session(),
    path,
    ...(typeof note === 'string' ? { note } : {}),
  });
  const file = isRecord(result) ? result['attachment'] : undefined;
  const name = isRecord(file) && typeof file['name'] === 'string' ? file['name'] : 'the file';
  return text(`Offered ${name} to the operator; it is in the chat to download.`);
};

// Same name, description and schema as flux-mcp.ts, so every harness offers files alike.
const fileSendTool: ToolDefinition = {
  name: 'flux_file_send',
  label: 'Offer a file',
  description:
    'Offer the operator a file to download on their phone or laptop, from the chat. The file is copied at the call, so later edits do not change what they get. Use it for a deliverable they asked for (a report, an export, an image), not for every file you touch. Any regular file you can read, up to 50 MiB.',
  promptSnippet: 'Offer the operator a file to download',
  promptGuidelines: [
    'Use flux_file_send when the operator asked for a deliverable they will want on their device; do not offer every file you touch.',
  ],
  parameters: {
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
  execute: (_id, params) => fileSend(params),
};

// pi's own fields for the PR tools; name, description and schema are flux-mcp.ts's (pr-tools.ts).
const prLabels: Record<
  (typeof prTools.definitions)[number]['name'],
  Pick<ToolDefinition, 'label' | 'promptSnippet' | 'promptGuidelines'>
> = {
  flux_pr_status: {
    label: 'Read a pull request',
    promptSnippet: "Read a GitHub pull request's checks, reviews and merge state",
    promptGuidelines: [
      'Use flux_pr_status instead of `gh pr view` or `gh pr checks` to read a pull request.',
    ],
  },
  flux_pr_wait: {
    label: 'Wait on a pull request',
    promptSnippet: 'Wait until a GitHub pull request finishes its checks, is reviewed or merges',
    promptGuidelines: [
      'Use flux_pr_wait instead of `gh pr checks --watch`, `gh run watch` or a sleep loop when waiting on CI, a review or a merge.',
    ],
  },
};

// The PR tools parse, ask and format exactly as flux-mcp.ts's do; only the socket is this file's,
// so an abort hangs up and the daemon lets go of a wait.
const prTool = (definition: (typeof prTools.definitions)[number]): ToolDefinition => ({
  name: definition.name,
  ...prLabels[definition.name],
  description: definition.description,
  parameters: definition.inputSchema,
  execute: async (_id, params, signal) =>
    text(
      await prTools.call((request) => control(request, signal), session())(definition.name, params),
    ),
});

// The operator's ask-tool switch (protocol.md § 7): the daemon sets `FLUX_ASK_TOOL=off` on a spawn
// that gets no flux_ask (for-agent.ts), read when pi loads the extension.
const askOn = (): boolean => process.env['FLUX_ASK_TOOL'] !== 'off';

const askTool: ToolDefinition = {
  name: 'flux_ask',
  label: 'Ask the operator',
  description:
    'Ask the operator a question and wait for the answer. Use it for any material decision instead of guessing. A managing session that opened yours may answer instead of the operator; the result then starts by saying so. Returns the answer text, or an empty string if nobody answered in time.',
  promptSnippet: 'Ask the operator a question and wait for the answer',
  promptGuidelines: [
    'Use flux_ask for any material decision (design choices, destructive actions, ambiguous requirements) instead of guessing.',
  ],
  parameters: {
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
  execute: (_id, params, signal) => ask(params, signal),
};

const fluxPiExtension = (pi: PiExtensionApi): void => {
  if (askOn()) pi.registerTool(askTool);
  pi.registerTool({
    name: 'flux_notify',
    label: 'Notify the operator',
    description:
      'Tell the operator something without waiting: progress (info), that the task is finished (done), or that you are stuck (blocked).',
    promptSnippet: 'Notify the operator without waiting',
    promptGuidelines: [
      'Call flux_notify with level "done" when the task is complete and "blocked" when you cannot proceed.',
    ],
    parameters: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'One or two sentences.' },
        level: { type: 'string', enum: ['info', 'done', 'blocked'] },
      },
      required: ['summary', 'level'],
    },
    execute: (_id, params) => notify(params),
  });
  pi.registerTool(fileSendTool);
  for (const definition of prTools.definitions) pi.registerTool(prTool(definition));
};

// pi's extension contract is a default export (docs/adr/0016); the named export is for tests.
// oxlint-disable-next-line import/no-default-export
export default fluxPiExtension;
