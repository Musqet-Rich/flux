import { mcpControl } from '../mcp-control.ts';
import { operatorTools } from '../operator-tools.ts';
import { prTools } from '../pr-tools.ts';
import type { RemovedStub } from '../removed-tools.ts';
import { removedTools } from '../removed-tools.ts';
import { reportTool } from '../report-tool.ts';

// The Flux tools for pi (ADR 0016): pi has no MCP client, so flux_report for a session with a
// manager (ADR 0063 § 4) or flux_choices and flux_push for one without (§ 3), and flux_pr (§ 7)
// are a pi extension loaded with `--extension`. Each call goes to the
// daemon over the control socket exactly as flux-mcp.ts does, through the same client
// (mcp-control.ts). pi loads the built file through jiti from the daemon's dist directory, outside
// any workspace resolution, so the build bundles what it imports into this one file
// (tsdown.config.ts; test/built-daemon.test.ts checks that nothing is left for jiti to resolve).

interface ToolResult {
  content: { type: 'text'; text: string }[];
  details: Record<string, never>;
}

interface ToolDefinition {
  name: string;
  label: string;
  description: string;
  // pi lists a tool in its prompt's "Available tools" only when it has one.
  promptSnippet?: string;
  promptGuidelines: string[];
  parameters: Record<string, unknown>;
  // pi aborts `signal` on `{"type":"abort"}`; a waiting flux_pr must let go of the socket then.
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

// The control-socket client flux-mcp.ts uses (mcp-control.ts), so a daemon restart reads the same
// here: the call is told it may not have completed. An abort hangs up the connection, which is what
// tells the daemon the call is over (flux_pr stops waiting); the model
// reads it as pi's abort, not the client's cancel.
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
      'Waiting on CI, a review or a merge, end your turn instead of `gh pr checks --watch`, `gh run watch` or a sleep loop: the change wakes you.',
    ],
  },
};

// flux_pr parses, asks and formats exactly as flux-mcp.ts's does; an abort hangs up, and the
// daemon lets go of its wait for a first read.
const prTool = (definition: (typeof prTools.definitions)[number]): ToolDefinition => ({
  name: definition.name,
  ...prLabels[definition.name],
  description: definition.description,
  parameters: definition.inputSchema,
  execute: async (_id, params, signal) =>
    text(await aborted(prTools.call(control, session())(definition.name, params, signal), signal)),
});

// A session with a manager (ADR 0063 § 4): the daemon sets `FLUX_REPORT_TOOL=on` (for-agent.ts),
// and drops any inherited value. Without it the session is top-level and gets flux_choices and
// flux_push instead (§ 3), as flux-mcp.ts without `--managed` does.
const reportOn = (): boolean => process.env['FLUX_REPORT_TOOL'] === 'on';

// pi's own fields for flux_choices and flux_push; name, description and schema are
// operator-tools.ts's.
const operatorLabels: Record<
  (typeof operatorTools.definitions)[number]['name'],
  Pick<ToolDefinition, 'label' | 'promptSnippet' | 'promptGuidelines'>
> = {
  flux_choices: {
    label: 'Offer quick replies',
    promptSnippet: 'Offer the operator quick-reply buttons for the question in your reply',
    promptGuidelines: [
      'flux_choices is optional: ask the question in your reply, and add buttons only when a few short answers cover it.',
    ],
  },
  flux_push: {
    label: "Ring the operator's phone",
    promptSnippet: "Ring the operator's phone in an emergency",
    promptGuidelines: [
      'Use flux_push only when you need the operator now; put the detail in your reply as well.',
    ],
  },
};

const operatorTool = (definition: (typeof operatorTools.definitions)[number]): ToolDefinition => ({
  name: definition.name,
  ...operatorLabels[definition.name],
  description: definition.description,
  parameters: definition.inputSchema,
  execute: async (_id, params) =>
    text(await operatorTools.call(control, session())(definition.name, params)),
});

// Same name, description and schema as flux-mcp.ts (report-tool.ts).
const reportPiTool: ToolDefinition = {
  name: reportTool.definition.name,
  label: 'Report to your manager',
  description: reportTool.definition.description,
  promptSnippet: 'Report to your manager at the end of every turn',
  promptGuidelines: [
    'Call flux_report once at the end of every turn: kind done when the task is complete, blocked when you cannot proceed, question when you need an answer, progress otherwise. The report is what wakes your manager.',
  ],
  parameters: reportTool.definition.inputSchema,
  execute: async (_id, params) => text(await reportTool.call(control, session())(params)),
};

// A tool 2.0 removed (removed-tools.ts): pi refuses a name it was not given, so it is registered
// as a stub whose only behaviour is the error naming its replacement, as flux-mcp.ts's are.
const removedPiTool = (definition: RemovedStub): ToolDefinition => ({
  name: definition.name,
  label: 'Removed in 2.0',
  description: definition.description,
  // No snippet, so the prompt does not advertise it.
  promptGuidelines: [],
  parameters: definition.inputSchema,
  execute: () =>
    Promise.reject(
      new FluxPiError(
        removedTools.floorError(definition.name, reportOn()) ?? definition.description,
      ),
    ),
});

const fluxPiExtension = (pi: PiExtensionApi): void => {
  if (reportOn()) pi.registerTool(reportPiTool);
  else
    for (const definition of operatorTools.definitions) pi.registerTool(operatorTool(definition));
  for (const definition of prTools.definitions) pi.registerTool(prTool(definition));
  for (const definition of removedTools.floorStubs(reportOn()))
    pi.registerTool(removedPiTool(definition));
};

// pi's extension contract is a default export (docs/adr/0016); the named export is for tests.
// oxlint-disable-next-line import/no-default-export
export default fluxPiExtension;
