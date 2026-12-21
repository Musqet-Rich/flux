import { guards } from '@flux/protocol';

import { chainTools } from './chain-floor/chain-tools.ts';
import { DaemonError } from './daemon-error.ts';
import { managerBroadcast } from './manager-broadcast.ts';
import { managerEventsTool } from './manager-events-tool.ts';
import { managerListTool } from './manager-list-tool.ts';
import type { Control } from './mcp-control.ts';

// The manager tools (ADR 0025): the fleet-control tool set flux-mcp.ts serves when started with
// --manager, forwarding each call to the daemon over the control socket. It is the `flux-manager`
// server in a session's .mcp.json only for a manager session (create-mcp-config.ts), and the
// daemon re-authorises every verb against the caller's persisted `manager` flag, so the tools are
// inert for any session that is not a manager. They ship inside flux-mcp.mjs rather than as a file
// of their own: a fourth release asset would fail every older daemon's exact-file-set manifest
// check, so no box could update onto it (docs/releases.md).

const { isString, isRecord, isInteger, isOneOf } = guards;

const tools = [
  managerListTool.tool,
  {
    name: 'flux_open',
    description:
      'Open a NEW session one tier below you, on its own worktree: the Director opens Leads, a Lead opens Builders, and a Builder opens nothing. The role follows from where it is placed, so there is no role argument; a plain manager outside the tiers opens a plain session and CANNOT open a manager. `repo` and `branch` are required; `harness` is "claude", "pi" or "opencode". `repo` may be a repository name (e.g. "flux"), matched against the repositories the box knows; an unknown or ambiguous name is refused with the candidates listed. Optionally name a saved agent, a model, an effort, a base branch, or a title. Returns the new session id and the repository path it opened in.',
    inputSchema: {
      type: 'object',
      properties: {
        repo: {
          type: 'string',
          description:
            'Repository path under the box repos dir, or its name (exact, or a unique prefix).',
        },
        branch: {
          type: 'string',
          description: 'Branch to create or check out for the session.',
        },
        harness: { type: 'string', enum: ['claude', 'pi', 'opencode'] },
        agent: {
          type: 'string',
          description:
            'Name of a saved Agent to seed the model, effort and prompt. It never sets the tier.',
        },
        model: { type: 'string' },
        effort: { type: 'string' },
        base: {
          type: 'string',
          description:
            "Base branch or commit the new branch starts from. `origin` is fetched first; with no base, a new branch starts from origin/<branch> when origin has it (an open PR's), else from the remote's default branch (origin/HEAD, e.g. origin/main), or the repository's HEAD when it has neither. Give a base as origin/<name>, since a local branch may be stale, and give none for a branch origin already has (an open PR's): a base starts it afresh without the PR's commits.",
        },
        title: { type: 'string' },
      },
      required: ['repo', 'branch', 'harness'],
    },
  },
  {
    name: 'flux_session_send',
    description:
      "Send a prompt to ANOTHER session's agent (never your own). Its agent runs the text as a user turn; `/clear` alone clears that session's context instead, and `/compact` (with an optional focus) compacts it once it is idle with nothing waiting: sent while it is busy, it is queued for then, a later `/compact` replacing it (any message sent during the compaction waits until it ends). `target` is that session's id. Refused while that session is waiting on an answer to a question: answer it with flux_session_answer if you opened the session, otherwise tell the operator. If that session's context is large, your message may be held while it saves its notes and compacts, and is delivered after; the result says so.",
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: "The other session's id." },
        text: {
          type: 'string',
          description: 'The message to send to that session.',
        },
      },
      required: ['target', 'text'],
    },
  },
  {
    name: 'flux_update',
    description:
      "Rename ANOTHER session, archive it, or both in one call. `target` is its id. `title` renames it: the label in the operator's tree and tabs, trimmed and at most 200 characters, only for a session directly under you (or, as a plain manager, one you opened that sits under no one), archived or not; logged on it as renamed by you. `archive: true` archives it: REVERSIBLE (the operator can reopen it), never deleting the worktree, branch or history, and refused while the operator holds that session or while it holds a message from the operator not yet given to it. Give at least one. Every refusal is checked first, so a refused archive leaves the title unchanged.",
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: "The other session's id." },
        title: { type: 'string', description: 'Its new title.' },
        archive: {
          type: 'boolean',
          enum: [true],
          description: 'true to archive it. Omit to leave it as it is.',
        },
      },
      required: ['target'],
    },
  },
  {
    name: 'flux_session_read',
    description:
      "Read a bounded digest of ANOTHER session's recent activity (roles and short text of its last N events), followed by its newest assistant message in full (up to 20,000 characters), then any question it is waiting on (askId and question in full), enough to supervise it without its whole history. It opens with what the session is doing: its state and, while it works, the message its turn is on (seq, sender, how long ago it was delivered) or the notes or compaction step it is on, then any message held while it compacts, queued behind the turn, or waiting for a turn; then its context size, level (ok, high or red) and last compaction when known. The last assistant message is labelled when it came before the message the turn is on, or when a newer message came after it. `target` is that session's id; `limit` defaults to 40.",
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: "The other session's id." },
        limit: {
          type: 'number',
          description: 'How many recent events to digest (default 40).',
        },
      },
      required: ['target'],
    },
  },
  {
    name: 'flux_session_answer',
    description:
      "Answer a question ANOTHER session is waiting on (its flux_ask). You may answer only sessions you opened; for any other, tell the operator. `target` is that session's id, `askId` the ask's id from flux_sessions_list or flux_session_read, `answer` your reply (one of the options, if it gave some). The first answer wins: if the operator, a timeout or anything else settled it first, you get already_answered.",
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: "The other session's id." },
        askId: { type: 'string', description: 'The id of the ask to answer.' },
        answer: { type: 'string', description: 'Your answer.' },
      },
      required: ['target', 'askId', 'answer'],
    },
  },
  managerEventsTool.tool,
  {
    name: 'flux_session_broadcast',
    description:
      'Send the same prompt to SEVERAL other sessions in one call: either `targets`, a list of session ids (duplicates and your own id are dropped), or `children: true`, every unarchived session you opened. Give exactly one. At most 20 targets. Each target is handled exactly as flux_session_send would handle it (same refusals, `/clear` clears, may be held while it compacts), and one refused target does not stop the others. Returns one line per target (sent, held or refused with the reason) and the totals.',
    inputSchema: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'The message to send to each session.',
        },
        targets: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: 20,
          description: 'The session ids to send to. Omit when using children.',
        },
        children: {
          type: 'boolean',
          enum: [true],
          description:
            'true to send to every unarchived session you opened. Omit when using targets.',
        },
      },
      required: ['text'],
    },
  },
];

// Only the fields that were provided are forwarded, so an omitted optional stays omitted rather
// than becoming a blank string the daemon guard would reject.
const openFields = (input: Record<string, unknown>): Record<string, unknown> => {
  const keys = ['agent', 'model', 'effort', 'base', 'title'] as const;
  const out: Record<string, unknown> = {};
  for (const key of keys) if (isString(input[key]) && input[key] !== '') out[key] = input[key];
  return out;
};

const openSession = async (
  control: Control,
  session: string,
  input: Record<string, unknown>,
): Promise<string> => {
  if (!isString(input['repo']) || !isString(input['branch'])) return 'repo and branch are required';
  const harness = isOneOf(input['harness'], ['claude', 'pi', 'opencode'])
    ? input['harness']
    : 'claude';
  const result = await control({
    type: 'session.open',
    session,
    repo: input['repo'],
    branch: input['branch'],
    harness,
    ...openFields(input),
    ...chainTools.reportOf(input),
  });
  const id = isRecord(result) && isString(result['session']) ? result['session'] : '?';
  const title = isRecord(result) && isString(result['title']) ? result['title'] : '';
  const repo = isRecord(result) && isString(result['repo']) ? ` in ${result['repo']}` : '';
  return `Opened session ${id}${title === '' ? '' : ` (${title})`}${repo}`;
};

const answerAsk = async (
  control: Control,
  session: string,
  input: Record<string, unknown>,
): Promise<string> => {
  const { target, askId, answer } = input;
  if (!isString(target) || !isString(askId) || !isString(answer)) {
    throw new DaemonError('bad_params', 'target, askId and answer are required');
  }
  if (answer.trim() === '') {
    throw new DaemonError(
      'bad_params',
      'answer must not be empty: give the session a reply (one of its options, if it offered some)',
    );
  }
  await control({ type: 'session.answer', session, target, askId, answer });
  return `Answered ask ${askId} on ${target}`;
};

// The title as the daemon stored it (the op trims it), and whether it was archived.
const updatedText = (target: string, result: unknown): string => {
  const title = isRecord(result) && isString(result['title']) ? result['title'] : undefined;
  const archived = isRecord(result) && result['archived'] === true;
  const renamed = title === undefined ? '' : `Renamed ${target} to "${title}"`;
  if (!archived) return renamed;
  const archive = 'archived (reversible; the operator can reopen it)';
  return renamed === ''
    ? `Archived ${target} (reversible; the operator can reopen it)`
    : `${renamed} and ${archive}`;
};

const updateSession = async (
  control: Control,
  session: string,
  input: Record<string, unknown>,
): Promise<string> => {
  const { target } = input;
  // A model filling optional fields sends null for one it means to leave out.
  const title = input['title'] ?? undefined;
  const flag = input['archive'] ?? undefined;
  if (!isString(target) || target === '') throw new DaemonError('bad_params', 'target is required');
  if (title !== undefined && !isString(title))
    throw new DaemonError('bad_params', 'title must be a string');
  if (flag !== undefined && typeof flag !== 'boolean')
    throw new DaemonError('bad_params', 'archive must be true or false');
  const archive = flag === true;
  if (title === undefined && !archive) {
    throw new DaemonError('bad_params', 'give a title, archive: true, or both');
  }
  // Refused here with the reason, not as the socket's bare `bad request` for an empty string.
  if (isString(title) && title.trim() === '') throw new DaemonError('bad_params', 'title is empty');
  const result = await control({
    type: 'session.update',
    session,
    target,
    ...(isString(title) ? { title } : {}),
    ...(archive ? { archive: true } : {}),
  });
  return updatedText(target, result);
};

// A send held while the session saves its notes and compacts (ADR 0042 § 20) says so, with the
// size that caused it: it is delivered after, not now. A `/compact` queued for a busy session
// (ADR 0056) says that.
const sentText = (target: string, result: unknown): string => {
  if (isRecord(result) && result['queued'] === 'compact')
    return `Queued for ${target}: it is busy, so the /compact runs once it is idle with nothing waiting. A later /compact replaces it; you need not resend it.`;
  const seq = isRecord(result) && isInteger(result['seq']) ? result['seq'] : '?';
  if (!isRecord(result) || result['deferred'] !== 'context')
    return `Sent to ${target} (seq ${seq})`;
  const tokens = isInteger(result['contextTokens'])
    ? ` (its context is ${Math.round(result['contextTokens'] / 1000)}k tokens)`
    : '';
  return `Held for ${target} (seq ${seq}): the session is saving its notes and compacting first${tokens}. Your message is delivered when that is done; you need not resend it.`;
};

const callTool =
  (control: Control, session: string) =>
  async (name: unknown, args: unknown): Promise<string> => {
    const input = isRecord(args) ? args : {};
    if (name === 'flux_sessions_list') return managerListTool.call(control, session, input);
    if (name === 'flux_open') return openSession(control, session, input);
    if (name === 'flux_session_send' && isString(input['target']) && isString(input['text'])) {
      const result = await control({
        type: 'session.send',
        session,
        target: input['target'],
        text: input['text'],
        ...chainTools.reportOf(input),
      });
      return sentText(input['target'], result);
    }
    if (name === 'flux_update') return updateSession(control, session, input);
    if (name === 'flux_session_answer') return answerAsk(control, session, input);
    if (name === 'flux_events_read') return managerEventsTool.call(control, session, input);
    if (name === 'flux_session_broadcast') return managerBroadcast.call(control, session, input);
    if (name === 'flux_session_read' && isString(input['target'])) {
      const limit = isInteger(input['limit'], 1) ? { limit: input['limit'] } : {};
      const result = await control({
        type: 'session.read',
        session,
        target: input['target'],
        ...limit,
        ...(input['brief'] === true ? { brief: true } : {}),
      });
      return isRecord(result) && isString(result['digest']) ? result['digest'] : '(no digest)';
    }
    throw new DaemonError('bad_params', `unknown or malformed tool ${String(name)}`);
  };

// One value export per file (engineering.md § Code style).
// `listed(chain)`: the tools as served, with a `chain` manager's extra parameters (ADR 0042).
const listed = (chain: boolean): typeof tools => chainTools.listed(tools, chain);

export const managerTools: {
  tools: typeof tools;
  listed: typeof listed;
  callTool: typeof callTool;
} = { tools, listed, callTool };
