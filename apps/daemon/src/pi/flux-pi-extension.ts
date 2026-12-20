import { mcpControl } from '../mcp-control.ts';
import { prTools } from '../pr-tools.ts';
import { reportTool } from '../report-tool.ts';

// The Flux tools for pi (ADR 0016): pi has no MCP client, so flux_ask, flux_notify,
// flux_file_send (ADR 0036), flux_report for a session with a manager (ADR 0063 § 4) and the PR
// tools flux_pr and flux_pr_wait (ADR 0045, 0063) are a pi
// extension loaded with `--extension`. Each call goes to the daemon over the control socket exactly
// as flux-mcp.ts does, through the same client (mcp-control.ts). pi loads the built file through
// jiti from the daemon's dist directory, outside any workspace resolution, so the build bundles
// what it imports into this one file (tsdown.config.ts; test/built-daemon.test.ts checks that
// nothing is left for jiti to resolve).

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

// The control-socket client flux-mcp.ts uses (mcp-control.ts), so a daemon restart reads the same
// here: a wait carried across it (wait-again.ts), any other call told it may not have completed.
// An abort hangs up the connection, which is what tells the daemon the call is over (an ask
// settles as aborted, a PR wait ends); the model reads it as pi's abort, not the client's cancel.
const aborted = async <T>(call: Promise<T>, signal?: AbortSignal): Promise<T> => {
  try {
    return await call;
  } catch (error) {
    throw signal?.aborted === true ? new FluxPiError('aborted by the operator') : error;
  }
};

const control = (request: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> =>
  aborted(mcpControl(socketPath())(request, signal), signal);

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
    ...(params['urgent'] === true ? { urgent: true } : {}),
    ...(params['push'] === true ? { push: true } : {}),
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
  flux_pr: {
    label: 'Read a pull request',
    promptSnippet:
      "Read a GitHub pull request's checks, reviews and merge state, and subscribe to it",
    promptGuidelines: [
      'Use flux_pr instead of `gh pr view` or `gh pr checks` to read a pull request.',
      'Reading a PR with flux_pr subscribes you: you are sent a message when it has a review, finished checks, a conflict, or merges or closes.',
    ],
  },
  flux_pr_wait: {
    label: 'Wait on a pull request',
    promptSnippet: 'Wait until a GitHub pull request finishes its checks, is reviewed or merges',
    promptGuidelines: [
      'Use flux_pr_wait instead of `gh pr checks --watch`, `gh run watch` or a sleep loop when waiting on CI, a review or a merge.',
      'If you are waiting on CI, a review or a merge, pass background: true and end your turn: you are sent a message when it ends.',
    ],
  },
};

// The PR tools parse, ask, carry a wait across a daemon restart and format exactly as flux-mcp.ts's
// do; an abort hangs up and the daemon lets go of a wait, and one during a reconnect stops it.
const prTool = (definition: (typeof prTools.definitions)[number]): ToolDefinition => ({
  name: definition.name,
  ...prLabels[definition.name],
  description: definition.description,
  parameters: definition.inputSchema,
  execute: async (_id, params, signal) =>
    text(await aborted(prTools.call(control, session())(definition.name, params, signal), signal)),
});

// The operator's ask-tool switch (protocol.md § 7): the daemon sets `FLUX_ASK_TOOL=off` on a spawn
// that gets no flux_ask (for-agent.ts), read when pi loads the extension.
const askOn = (): boolean => process.env['FLUX_ASK_TOOL'] !== 'off';

// A session with a manager (ADR 0063 § 4): the daemon sets `FLUX_REPORT_TOOL=on` (for-agent.ts).
const reportOn = (): boolean => process.env['FLUX_REPORT_TOOL'] === 'on';

// Same name, description and schema as flux-mcp.ts (report-tool.ts).
const reportPiTool: ToolDefinition = {
  name: reportTool.definition.name,
  label: 'Report to your manager',
  description: reportTool.definition.description,
  promptSnippet: 'Report to your manager at the end of every turn',
  promptGuidelines: [
    'Call flux_report once at the end of every turn, as your last action, with kind done when the task is complete and blocked when you cannot proceed.',
  ],
  parameters: reportTool.definition.inputSchema,
  execute: async (_id, params) => text(await reportTool.call(control, session())(params)),
};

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
    execute: (_id, params) => notify(params),
  });
  pi.registerTool(fileSendTool);
  if (reportOn()) pi.registerTool(reportPiTool);
  for (const definition of prTools.definitions) pi.registerTool(prTool(definition));
};

// pi's extension contract is a default export (docs/adr/0016); the named export is for tests.
// oxlint-disable-next-line import/no-default-export
export default fluxPiExtension;
