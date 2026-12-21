import { guards } from '@flux/protocol';

import { DaemonError } from './daemon-error.ts';
import type { Control } from './mcp-control.ts';

// `flux_send(to, text, fresh?)` (ADR 0063 § 2), the one order a Director or Lead gives, folding
// flux_session_send and flux_session_broadcast. `to` is one session id (`session.send`, the text
// unchanged), a list of ids, or "children" (`session.broadcast`, manager-broadcast.ts, which
// labels each copy as a broadcast when it has more than one target). The box checks the scope of
// each target, so one outside it is refused there. `fresh` clears each target first, refused on
// its unfinished work; a send to an archived Builder revives it (§ 13, manager/reuse-gate.ts).

const { isString, isRecord, isInteger, isArrayOf, isOneOf, isBoolean } = guards;

const children = 'children';

const tool = {
  name: 'flux_send',
  description:
    'Order sessions under you (never your own). `to` is one session id, a list of ids (duplicates and your own id are dropped, at most 20), or "children": every unarchived session under you. One session gets your text as written. When there are several, each gets it labelled "Broadcast from <you> to N sessions: act on it, do not relay it." (N counts every session you named, a refused one included; a slash command goes unlabelled), and one refused target does not stop the others. The agent runs the text as a user turn; `/clear` alone clears that session\'s context instead, and `/compact` (with an optional focus) compacts it once it is idle with nothing waiting (sent while it is busy, it is queued for then). If a session\'s context is large, your message may be held while it saves its notes and compacts, and is delivered after; the result says so. Reuse a Builder rather than opening another: a send to one whose agent exited, or to an archived Builder of yours, revives it with its context (an archived one counts against your cap of 8 again, and is refused at it). `fresh: true` clears it first, keeping its session and worktree, so it starts the new work with no prior context; it is refused, clearing nothing, while it is mid-turn, its worktree has uncommitted changes, or a PR it published is still open.',
  inputSchema: {
    type: 'object',
    properties: {
      to: {
        anyOf: [
          { type: 'string', description: 'A session id, or "children".' },
          {
            type: 'array',
            items: { type: 'string' },
            minItems: 1,
            maxItems: 20,
            description: 'Session ids.',
          },
        ],
        description: 'A session id, a list of session ids, or "children".',
      },
      text: { type: 'string', description: 'The message to send.' },
      fresh: {
        type: 'boolean',
        description:
          "Clear each target's context before it gets the text; refused while it has unfinished work.",
      },
    },
    required: ['to', 'text'],
  },
};

const filled = (v: unknown): v is string => isString(v) && v !== '';

type Request =
  | { type: 'session.send'; session: string; target: string; text: string; fresh?: true }
  | { type: 'session.broadcast'; session: string; text: string; targets: string[]; fresh?: true }
  | { type: 'session.broadcast'; session: string; text: string; children: true; fresh?: true };

// Checked here so a malformed call never leaves the tool; the daemon re-checks the frame. A
// `fresh: false` is a plain send, so the frame carries `fresh` only when it is true.
const requestOf = (session: string, input: Record<string, unknown>): Request => {
  const { to, text } = input;
  if (!filled(text)) throw new DaemonError('bad_params', 'text is required');
  if (input['fresh'] !== undefined && !isBoolean(input['fresh']))
    throw new DaemonError('bad_params', 'fresh must be true or false');
  const fresh = input['fresh'] === true ? { fresh: true as const } : {};
  if (to === children)
    return { type: 'session.broadcast', session, text, children: true, ...fresh };
  if (filled(to)) return { type: 'session.send', session, target: to, text, ...fresh };
  if (isArrayOf(to, filled) && to.length > 0)
    return { type: 'session.broadcast', session, text, targets: to, ...fresh };
  throw new DaemonError(
    'bad_params',
    'to must be a session id, a list of session ids, or "children"',
  );
};

// The queued messages a clear dropped, by sender, so the sender is not left waiting on them.
const droppedNote = (from: unknown): string => {
  if (!isArrayOf(from, isString) || from.length === 0) return '';
  const count = from.length === 1 ? '1 queued message' : `${String(from.length)} queued messages`;
  return `, dropping ${count} it had not read yet (from ${[...new Set(from)].join(', ')})`;
};

// How the target was reused (ADR 0063 § 13): revived from the archive, cleared first, or both,
// and what the clear dropped.
const reuseNote = (result: unknown): string => {
  if (!isRecord(result)) return '';
  const notes = [
    ...(result['revived'] === true ? ['revived from the archive'] : []),
    ...(result['fresh'] === true ? ['cleared first'] : []),
  ];
  const how = notes.length === 0 ? '' : `, ${notes.join(' and ')}`;
  return `${how}${droppedNote(result['dropped'])}`;
};

// A send held while the session saves its notes and compacts (ADR 0042 § 20) says so, with the
// size that caused it: it is delivered after, not now. A `/compact` queued for a busy session
// (ADR 0056) says that.
const sentText = (target: string, result: unknown): string => {
  if (isRecord(result) && result['queued'] === 'compact')
    return `Queued for ${target}: it is busy, so the /compact runs once it is idle with nothing waiting. A later /compact replaces it; you need not resend it.`;
  const seq = isRecord(result) && isInteger(result['seq']) ? result['seq'] : '?';
  const how = reuseNote(result);
  if (!isRecord(result) || result['deferred'] !== 'context')
    return `Sent to ${target} (seq ${seq})${how}`;
  const tokens = isInteger(result['contextTokens'])
    ? ` (its context is ${Math.round(result['contextTokens'] / 1000)}k tokens)`
    : '';
  return `Held for ${target} (seq ${seq})${how}: the session is saving its notes and compacting first${tokens}. Your message is delivered when that is done; you need not resend it.`;
};

interface Outcome {
  target: string;
  outcome: 'sent' | 'held' | 'refused';
  seq?: number;
  contextTokens?: number;
  reason?: string;
  queued?: true;
  fresh?: true;
  revived?: true;
  dropped?: string[];
}

const isOutcome = (v: unknown): v is Outcome =>
  isRecord(v) && isString(v['target']) && isOneOf(v['outcome'], ['sent', 'held', 'refused']);

const line = (r: Outcome): string => {
  const seq = r.seq === undefined ? '?' : String(r.seq);
  const how = reuseNote(r);
  if (r.outcome === 'sent') return `${r.target}: sent (seq ${seq})${how}`;
  if (r.outcome === 'refused') return `${r.target}: refused: ${r.reason ?? 'unknown reason'}`;
  if (r.queued === true) return `${r.target}: queued: busy, its /compact runs once it is idle`;
  const tokens =
    r.contextTokens === undefined
      ? ''
      : `, its context is ${String(Math.round(r.contextTokens / 1000))}k tokens`;
  return `${r.target}: held (seq ${seq})${how}: saving its notes and compacting first${tokens}; delivered when that is done, no need to resend`;
};

// A list or `children`: one line per target, then the totals.
const fannedText = (result: unknown): string => {
  const list = isRecord(result) && Array.isArray(result['results']) ? result['results'] : [];
  const rows = list.filter((r) => isOutcome(r));
  const total = (outcome: Outcome['outcome']): number =>
    rows.filter((r) => r.outcome === outcome).length;
  const noun = rows.length === 1 ? 'session' : 'sessions';
  const how = rows.length > 1 ? ', labelled as a broadcast' : '';
  const totals = `Sent to ${String(rows.length)} ${noun}${how}: ${String(total('sent'))} sent, ${String(total('held'))} held, ${String(total('refused'))} refused.`;
  return [...rows.map((r) => line(r)), totals].join('\n');
};

const call = async (
  control: Control,
  session: string,
  input: Record<string, unknown>,
): Promise<string> => {
  const request = requestOf(session, input);
  const result = await control(request);
  return request.type === 'session.send' ? sentText(request.target, result) : fannedText(result);
};

// One value export per file (engineering.md § Code style).
export const managerSendTool: { tool: typeof tool; call: typeof call } = { tool, call };
