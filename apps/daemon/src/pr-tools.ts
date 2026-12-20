import { guards } from '@flux/protocol';

import { controlLost } from './control-lost.ts';
import { DaemonError } from './daemon-error.ts';
import type { Control } from './mcp-control.ts';
import type { PrAnswer, PrOutcome, PrUntil } from './pr-control.ts';
import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';
import { prToolsText } from './pr-tools-text.ts';
import type { Asked } from './wait-again.ts';
import { waitAgain } from './wait-again.ts';

// The Flux PR tools (ADR 0045, Consequences) on the ordinary `flux` MCP server (flux-mcp.ts):
// flux_pr (ADR 0063 § 7) and flux_pr_wait answer from the daemon's one PR poller over the control socket
// (`pr.status`, `pr.wait`; pr-control.ts), so an agent never polls GitHub itself. Asking about a
// PR also adds it to the watch list, so its checks, reviews and merge reach the session's log
// and wake it (pr-subscription.ts).
// Both change nothing, so a daemon restart under one is carried across (wait-again.ts): the call
// is made again, the wait with the same arguments, what is left of its timeout and its first start
// (`since`, pr-wait-since.ts). A background wait (ADR 0058) returns at once: the daemon keeps it
// (create-pr-wakes.ts) and sends the session a message when it ends.

const { isString, isRecord, isInteger, isOneOf, isBoolean } = guards;

const untils: readonly PrUntil[] = ['checks', 'review', 'clean', 'merged', 'change'];
// Every outcome the daemon may send; one this build does not know is an error, not a crash.
const outcomes: readonly PrOutcome[] = [
  'known',
  'stale',
  'met',
  'ended',
  'stuck',
  'moved',
  'timeout',
  'unwatched',
  'no_checks',
  'pending',
  'gone',
  'refused',
  'told',
];
// A blocking wait holds the agent's MCP call open, and Claude Code drops a call that sends nothing
// for 30 minutes, so it stays below that (friction 16, ADR 0058 § 1): default and cap alike.
const maxMinutes = 25;
// A background wait keeps no turn open, so it may run a day (ADR 0058 § 1).
const maxBackgroundMinutes = 24 * 60;
// Sent explicitly when a blocking call names no timeout, rather than left to the daemon's longer
// default (pr-control.ts); also the budget for carrying the call across a restart.
const defaultWaitMs = maxMinutes * 60_000;
const statusWaitMs = 90_000;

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
  {
    name: 'flux_pr_wait' as const,
    description:
      'Wait until something happens to a GitHub pull request, then return its state. Use this INSTEAD OF `gh pr checks --watch`, `gh run watch` or a sleep loop around `gh`: the daemon\'s one poller reads GitHub once a minute for every session, so waiting costs no API calls. `until`: `checks` (every check on the head has finished, passed or failed, in a read the daemon asked for after you called, so at least a minute; every check skipped is not finished; if no check at all, or only skipped ones, shows on the head for three minutes of waiting, the wait stops and says no CI runs on it), `review` (a new review is submitted), `clean` (GitHub would merge it now; it also stops on merge conflicts, a draft, a branch behind its base, or failed checks, which need you), `merged`, or `change` (any change to its state, head, checks, reviews or labels). Any wait also stops when the PR is merged or closed. After a push, pass `sha` so an older head\'s result does not answer; if someone else pushes over it, the wait stops and says so. Blocks your turn until then or until `timeoutMinutes` (at most 25). With `background: true` it returns at once instead: the daemon keeps the wait, and when it ends, however it ends, you are sent a message saying so ("Background wait on owner/name#123 ended: ..."), which starts a turn if you are idle. Use it to end your turn while CI, a review or a merge takes its time, rather than waiting again and again; your manager is not woken by your quiet turns while it is pending. One background wait per PR: asking again replaces it; at most 10 at once.',
    inputSchema: {
      type: 'object',
      properties: {
        pr: prParam,
        until: { type: 'string', enum: untils },
        sha: {
          type: 'string',
          description:
            'Optional: the commit you pushed (full or abbreviated); `checks` and `clean` wait for it to be the head.',
        },
        timeoutMinutes: {
          type: 'integer',
          minimum: 1,
          maximum: maxBackgroundMinutes,
          description:
            'Optional: give up after this long. Blocking: default 25, at most 25. Background: default 60, at most 1440 (a day).',
        },
        background: {
          type: 'boolean',
          description:
            'Optional: return at once and be sent a message when the wait ends (default false).',
        },
      },
      required: ['pr', 'until'],
    },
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

// A commit hash, full or abbreviated; absent or blank is none. GitHub names commits by SHA-1, 40
// hex digits, so a longer hash (a SHA-256 one, friction F8) can never be a PR's head: it is
// refused with why, rather than taken and left to wait out its timeout.
const shaOf = (value: unknown): { sha?: string } => {
  const sha = isString(value) ? value.trim() : value;
  if (sha === undefined || sha === '') return {};
  if (isString(sha) && /^[0-9a-f]{7,40}$/iu.test(sha)) return { sha };
  if (isString(sha) && /^[0-9a-f]{41,}$/iu.test(sha)) {
    throw new DaemonError(
      'bad_params',
      `sha has ${String(sha.length)} hex digits, but GitHub names commits by 40-digit SHA-1 ` +
        "hashes, so it can't be a PR's head: pass the pushed commit's `git rev-parse HEAD`",
    );
  }
  throw new DaemonError(
    'bad_params',
    'sha must be a commit hash (git rev-parse HEAD), 7 to 40 hex digits',
  );
};

// Whole minutes, at most the cap. Absent is 25 minutes for a blocking wait and the daemon's default
// for a background one. A blocking wait asking for more is refused, saying how to wait longer and
// why it may not (ADR 0058 § 1).
const timeoutOf = (minutes: unknown, background: boolean): { timeoutMs?: number } => {
  if (minutes === undefined) return background ? {} : { timeoutMs: defaultWaitMs };
  const cap = background ? maxBackgroundMinutes : maxMinutes;
  if (isInteger(minutes, maxMinutes + 1) && !background) {
    throw new DaemonError(
      'bad_params',
      `timeoutMinutes is at most ${String(maxMinutes)} for a wait that blocks your turn, since ` +
        "a wait that blocks your turn longer can be cut off by the agent's harness; pass " +
        '`background: true` to wait longer (up to 1440) without holding the turn open',
    );
  }
  if (!isInteger(minutes, 1) || minutes > cap) {
    throw new DaemonError(
      'bad_params',
      `timeoutMinutes must be a whole number from 1 to ${String(cap)}`,
    );
  }
  return { timeoutMs: minutes * 60_000 };
};

const backgroundOf = (value: unknown): boolean => {
  if (value === undefined || isBoolean(value)) return value === true;
  throw new DaemonError('bad_params', 'background must be true or false');
};

// What a background wait waits for, as its reply says it.
const awaited: Record<PrUntil, string> = {
  checks: 'every check on the head has finished',
  review: 'a new review comes in',
  clean: 'GitHub would merge it',
  merged: 'it merges',
  change: 'anything about it changes',
};

// The daemon's answer to a background wait (create-pr-wakes.ts).
const isStarted = (v: unknown): v is { deadline: string; replaced: boolean } =>
  isRecord(v) && isString(v['deadline']) && isBoolean(v['replaced']);

// Started: what is watched, until when, and that a message will come.
const background = async (
  control: Control,
  request: Record<string, unknown> & { until: PrUntil },
  signal?: AbortSignal,
): Promise<string> => {
  const started = await control({ ...request, background: true }, signal);
  if (!isStarted(started)) {
    throw new DaemonError('internal', 'the daemon sent an unreadable background wait');
  }
  const pr = `${String(request['repo'])}#${String(request['number'])}`;
  return [
    `Waiting in the background on ${pr} until ${awaited[request.until]}, giving up at ` +
      `${started.deadline}.${started.replaced ? ' This replaces your earlier wait on it.' : ''}`,
    `You can end your turn now. When the wait ends, however it ends, the daemon sends you a ` +
      `message starting "Background wait on ${pr} ended:", which starts a turn if you are idle.`,
  ].join('\n');
};

// A status or a wait is asked again as it was, with the time it has left, so a status cut off by a
// restart waits no more than its 90 seconds in all.
const status = async (
  control: Control,
  target: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<string> => {
  const first = { type: 'pr.status', ...target };
  const calls = {
    first,
    again: ({ timeoutMs }: { timeoutMs: number }) => ({ ...first, timeoutMs }),
  };
  const answered = await waitAgain.run(control, calls, statusWaitMs, signal);
  if (answered === null) return controlLost.interrupted('flux_pr');
  return prToolsText(asAnswer(answered.result));
};

const call =
  (control: Control, session: string) =>
  async (name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<string> => {
    const ref = refOf(args['pr']);
    const target = { session, repo: prPollerRef.repoOf(ref), number: ref.number };
    if (name === 'flux_pr') return status(control, target, signal);
    const until = args['until'];
    if (!isOneOf(until, untils)) {
      throw new DaemonError('bad_params', `until must be one of ${untils.join(', ')}`);
    }
    const kept = backgroundOf(args['background']);
    const timeout = timeoutOf(args['timeoutMinutes'], kept);
    const first = { type: 'pr.wait', ...target, until, ...shaOf(args['sha']), ...timeout };
    if (kept) return background(control, first, signal);
    // Re-issued with its first start, so what happened while the daemon was down still counts.
    const again = ({ timeoutMs, since }: Asked) => ({ ...first, timeoutMs, since });
    const budget = timeout.timeoutMs ?? defaultWaitMs;
    const answered = await waitAgain.run(control, { first, again }, budget, signal);
    if (answered === null) return controlLost.interrupted('flux_pr_wait');
    return prToolsText(asAnswer(answered.result), until);
  };

export const prTools: {
  definitions: typeof definitions;
  names: readonly string[];
  call: typeof call;
} = { definitions, names: definitions.map((d) => d.name), call };
