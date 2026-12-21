import { guards } from '@flux/protocol';

import { controlLost } from './control-lost.ts';
import { DaemonError } from './daemon-error.ts';
import type { Control } from './mcp-control.ts';
import type { PrAnswer, PrOutcome } from './pr-control.ts';
import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';
import { prToolsText } from './pr-tools-text.ts';

// The Flux PR tool (ADR 0045, Consequences) on the ordinary `flux` MCP server (flux-mcp.ts):
// flux_pr (ADR 0063 § 7) answers from the daemon's one PR poller over the control socket
// (`pr.status`, pr-control.ts), so an agent never polls GitHub itself. Reading a PR also adds it to
// the watch list, so its checks, reviews and merge reach the session's log and wake it
// (pr-subscription.ts). There is no wait: the session ends its turn and is woken.

const { isString, isRecord, isInteger, isOneOf } = guards;

// Every outcome the daemon may send; one this build does not know is an error, not a crash.
const outcomes: readonly PrOutcome[] = ['known', 'stale', 'pending', 'gone', 'refused', 'told'];

const prParam = {
  type: 'string',
  description:
    'The pull request: its URL (https://github.com/owner/name/pull/123) or owner/name#123.',
};

const definitions = [
  {
    name: 'flux_pr' as const,
    description:
      'A GitHub pull request\'s state as the Flux daemon last read it: open, merged or closed, the head, every check and which failed or are still running, the reviews and review decision, mergeability and labels. Reading a PR also subscribes you to it: the daemon wakes you, with a message starting "PR owner/name#123 changed:", on a review, the checks on its head finishing, a merge conflict, a merge or a close; what was already there when you read it does not wake you. A PR you open is subscribed already once Flux sees it published; reading it once makes sure. Use this INSTEAD OF `gh pr view`, `gh pr checks` or any loop of them: the daemon asks GitHub once a minute for every session together, so this costs no API calls. A PR you only read stays subscribed until a day after you last read it, at most 20 per session (reading another drops the one you read least lately); one you opened stays subscribed until it merges or closes. A PR not read yet is answered after the next poll, within about a minute.',
    inputSchema: { type: 'object', properties: { pr: prParam }, required: ['pr'] },
  },
];

// `owner/name#123`, or a github.com pull request URL.
const refOf = (pr: unknown): PrRef => {
  const text = isString(pr) ? pr.trim() : '';
  const short = /^([^/#\s]+\/[^/#\s]+)#(\d+)$/u.exec(text);
  const ref =
    short === null
      ? /\/pull\/\d+\/?$/u.test(text)
        ? prPollerRef.parse(text, 0)
        : null
      : prPollerRef.parse(short[1] ?? '', Number(short[2]));
  if (ref === null) {
    throw new DaemonError(
      'bad_params',
      'pr must be a pull request URL (https://github.com/owner/name/pull/123) or owner/name#123',
    );
  }
  return ref;
};

// The daemon's own shape (pr-control.ts), checked only as far as the text needs to trust it.
const isAnswer = (v: unknown): v is PrAnswer =>
  isRecord(v) &&
  isString(v['repo']) &&
  isInteger(v['number'], 1) &&
  isOneOf(v['outcome'], outcomes) &&
  (v['sighting'] === null || isRecord(v['sighting']));

const asAnswer = (result: unknown): PrAnswer => {
  if (!isAnswer(result))
    throw new DaemonError('internal', 'the daemon sent an unreadable PR answer');
  return result;
};

// A read a daemon restart cut off: a plain result, not the error a call with an effect gets
// (control-lost.ts), since reading again is always safe.
const reread =
  'The flux daemon restarted or stopped during this read, so it has no answer. flux_pr changes ' +
  'nothing: call it again.';

// One round trip: the daemon answers from what it has read, or after the next poll for a PR it has
// not read yet (pr-control.ts).
const call =
  (control: Control, session: string) =>
  async (_name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<string> => {
    const ref = refOf(args['pr']);
    const target = { session, repo: prPollerRef.repoOf(ref), number: ref.number };
    try {
      return prToolsText(asAnswer(await control({ type: 'pr.status', ...target }, signal)));
    } catch (error) {
      if (controlLost.kindOf(error) === 'dropped' && signal?.aborted !== true) return reread;
      throw error;
    }
  };

export const prTools: {
  definitions: typeof definitions;
  names: readonly string[];
  call: typeof call;
  reread: string;
} = { definitions, names: definitions.map((d) => d.name), call, reread };
