import { guards } from '@flux/protocol';

import { DaemonError } from './daemon-error.ts';
import type { QuerySlot } from './pr-poller-query.ts';
import { prPollerRef } from './pr-poller-ref.ts';

// Reads one GraphQL response (pr-poller-query.ts) into the cached state of each pull request
// asked for (ADR 0045 § 2). A PR GitHub answered null for carries an entry in `errors` too (and gh
// exits 1 over it); it is null here only when that error says it does not exist. Any field of an
// unexpected shape reads as empty rather than failing the batch.

const { isRecord, isString, isNumber } = guards;

// A check run (`conclusion` null until it completes) or a commit status (`PENDING` and
// `EXPECTED` read as null, still to come), under one shape.
export interface PrCheck {
  name: string;
  conclusion: string | null;
}

export interface PrReview {
  state: string;
  author: string;
  submittedAt: string;
}

// A workflow run's check suite on the head: when GitHub made it (as the run was queued, before any
// job in it ran) and whether the run has completed. Suites of other apps are left out: some stay
// queued for good.
export interface PrRun {
  at: string;
  done: boolean;
}

export interface PrState {
  repo: string;
  number: number;
  url: string;
  // `OPEN`, `MERGED` or `CLOSED`.
  state: string;
  // The PR author's login; empty when GitHub names none (a deleted account).
  author: string;
  headRef: string;
  headSha: string;
  mergeable: string;
  mergeStateStatus: string;
  reviewDecision: string | null;
  labels: string[];
  // Oldest first, the last thirty.
  reviews: PrReview[];
  // The rollup over the head commit's checks: `SUCCESS`, `FAILURE`, `ERROR`, `PENDING`,
  // `EXPECTED`, or null when it has none. `PENDING` with no runs when GitHub's rollup was for
  // another commit than the head (checksOf).
  checks: { state: string | null; runs: PrCheck[] };
  // When labels were last added to the PR (its last 5 labellings, oldest first), and the workflow
  // runs on the head, as GitHub dates them. Nothing reads them since ADR 0063 slice 11 removed the
  // waits that did; they stay because the captured query fixture asks for them. Absent when GitHub
  // names none.
  labellings?: string[];
  runs?: PrRun[];
}

export interface RateLimit {
  remaining: number;
  resetAt: string;
}

export interface PollResult {
  // Null for a PR GitHub says does not exist; absent for one it could not answer about.
  prs: Map<string, PrState | null>;
  // The error type GitHub gave for a PR it answered null about for another reason (`FORBIDDEN`).
  refused: Map<string, string>;
  rateLimit: RateLimit | null;
}

const str = (v: unknown): string => (isString(v) ? v : '');

const nodes = (v: unknown): unknown[] =>
  isRecord(v) && Array.isArray(v['nodes']) ? v['nodes'] : [];

const check = (node: unknown): PrCheck[] => {
  if (!isRecord(node)) return [];
  if (node['__typename'] === 'StatusContext') {
    const state = str(node['state']);
    const done = state !== 'PENDING' && state !== 'EXPECTED' && state !== '';
    return [{ name: str(node['context']), conclusion: done ? state : null }];
  }
  const conclusion = node['conclusion'];
  return [{ name: str(node['name']), conclusion: isString(conclusion) ? conclusion : null }];
};

const review = (node: unknown): PrReview[] => {
  if (!isRecord(node)) return [];
  const author = isRecord(node['author']) ? str(node['author']['login']) : '';
  return [{ state: str(node['state']), author, submittedAt: str(node['submittedAt']) }];
};

// The head's checks, from the PR's own rollup, which names the commit it is for. A rollup for
// another commit than `headRefOid` (one a push has not caught up with, or one without a commit
// named) says nothing about the head: its checks read as pending with none listed, so no verdict
// is drawn and no wait takes it for a head without CI. No rollup at all is a head with no checks.
const checksOf = (pr: Record<string, unknown>): PrState['checks'] => {
  const rollup = pr['statusCheckRollup'];
  if (!isRecord(rollup)) return { state: null, runs: [] };
  const commit = rollup['commit'];
  const oid = isRecord(commit) ? str(commit['oid']) : '';
  if (oid === '' || oid !== str(pr['headRefOid'])) return { state: 'PENDING', runs: [] };
  return {
    state: str(rollup['state']),
    runs: nodes(rollup['contexts']).flatMap((node) => check(node)),
  };
};

const dated = (at: string): boolean => Number.isFinite(Date.parse(at));

// The workflow runs among the head's last check suites, read only from a rollup for the head. A run
// whose status is not `COMPLETED`, or missing, counts as still running: it holds a wait no longer
// than the wait's own timeout, while a run taken for done could end it on the run before.
const runsOf = (pr: Record<string, unknown>): { runs?: PrRun[] } => {
  const rollup = pr['statusCheckRollup'];
  const commit = isRecord(rollup) ? rollup['commit'] : null;
  if (!isRecord(commit) || str(commit['oid']) !== str(pr['headRefOid'])) return {};
  const runs = nodes(commit['checkSuites']).flatMap((node) =>
    isRecord(node) && isRecord(node['workflowRun']) && dated(str(node['createdAt']))
      ? [{ at: str(node['createdAt']), done: str(node['status']) === 'COMPLETED' }]
      : [],
  );
  return runs.length === 0 ? {} : { runs };
};

const labellingsOf = (pr: Record<string, unknown>): { labellings?: string[] } => {
  const times = nodes(pr['timelineItems'])
    .map((event) => (isRecord(event) ? str(event['createdAt']) : ''))
    .filter((at) => dated(at));
  return times.length === 0 ? {} : { labellings: times };
};

const prState = (slot: QuerySlot, pr: Record<string, unknown>): PrState => ({
  repo: prPollerRef.repoOf(slot.ref),
  number: slot.ref.number,
  url: str(pr['url']),
  state: str(pr['state']),
  author: isRecord(pr['author']) ? str(pr['author']['login']) : '',
  headRef: str(pr['headRefName']),
  headSha: str(pr['headRefOid']),
  mergeable: str(pr['mergeable']),
  mergeStateStatus: str(pr['mergeStateStatus']),
  reviewDecision: isString(pr['reviewDecision']) ? pr['reviewDecision'] : null,
  labels: nodes(pr['labels']).flatMap((l) => (isRecord(l) ? [str(l['name'])] : [])),
  reviews: nodes(pr['reviews']).flatMap((node) => review(node)),
  checks: checksOf(pr),
  ...labellingsOf(pr),
  ...runsOf(pr),
});

const rateLimitOf = (data: Record<string, unknown>): RateLimit | null => {
  const limit = data['rateLimit'];
  return isRecord(limit) &&
    isNumber(limit['remaining']) &&
    isString(limit['resetAt']) &&
    Number.isFinite(Date.parse(limit['resetAt']))
    ? { remaining: limit['remaining'], resetAt: limit['resetAt'] }
    : null;
};

const errorsOf = (root: Record<string, unknown>): Record<string, unknown>[] =>
  Array.isArray(root['errors']) ? root['errors'].filter((e) => isRecord(e)) : [];

// An answer with no `data` at all is a failure, named by GitHub's own messages: GraphQL's
// `errors`, or the REST-shaped `message` a secondary rate limit or a bad token answers with.
// Text that is not JSON throws from the parse.
const dataOf = (root: unknown): Record<string, unknown> => {
  if (isRecord(root) && isRecord(root['data'])) return root['data'];
  const record = isRecord(root) ? root : {};
  const messages = [record, ...errorsOf(record)].flatMap((e) =>
    isString(e['message']) ? [e['message']] : [],
  );
  throw new DaemonError('gh_error', messages.join('; ') || 'GitHub answered without data');
};

// GitHub refusing this login the PR, as opposed to failing to answer this once.
const accessErrors = new Set(['FORBIDDEN', 'INSUFFICIENT_SCOPES']);

// The type of each error GitHub put at an alias (`r0` or `r0.p1`). Only `NOT_FOUND` makes a PR
// gone; a null for any other reason (no access through SSO, a scope, an error deeper in the PR)
// says nothing about the PR, so it is left out of `prs` and polled again; an access refusal's type
// is kept in `refused` for the PR tools to report.
const errorTypes = (root: Record<string, unknown>): Map<string, string> =>
  new Map(
    errorsOf(root).flatMap((e) =>
      Array.isArray(e['path']) ? [[e['path'].join('.'), str(e['type']) || 'ERROR'] as const] : [],
    ),
  );

export const prPollerParse = (text: string, slots: QuerySlot[]): PollResult => {
  const root: unknown = JSON.parse(text);
  const data = dataOf(root);
  const errors = errorTypes(isRecord(root) ? root : {});
  const prs = new Map<string, PrState | null>();
  const refused = new Map<string, string>();
  for (const slot of slots) {
    const repo = data[slot.repo];
    const pr = isRecord(repo) ? repo[slot.pr] : null;
    const key = prPollerRef.key(slot.ref);
    const error = errors.get(`${slot.repo}.${slot.pr}`) ?? errors.get(slot.repo);
    if (isRecord(pr)) prs.set(key, prState(slot, pr));
    else if (error === 'NOT_FOUND') prs.set(key, null);
    else if (error !== undefined && accessErrors.has(error)) refused.set(key, error);
  }
  return { prs, refused, rateLimit: rateLimitOf(data) };
};
