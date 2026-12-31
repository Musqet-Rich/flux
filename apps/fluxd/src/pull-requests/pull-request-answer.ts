import type { PullRequest } from '@flux/protocol';

import { list } from '../agent/list.ts';
import { record } from '../agent/record.ts';
import { cutText } from '../cut-text.ts';
import { type SeenTest, seenTests } from './seen-tests.ts';

export type Seen = Pick<PullRequest, 'state' | 'head' | 'title' | 'checks' | 'review'>;

// What is seen beside that. It stands in no log, so it is known only until fluxd ends.
export interface SeenDetails {
  readonly tests: readonly SeenTest[];
  // There are more tests than these.
  readonly hasMore: boolean;
  // With its base branch.
  readonly hasConflicts: boolean;
  // GitHub says that it has none. For a while after each push, also one to the base branch, it says neither.
  readonly isMergeable?: boolean;
  // When a review asked for changes the last time, by GitHub's clock.
  readonly changesAt?: number;
}

export interface GithubAnswer {
  // By id. One that is in neither got no answer this time.
  readonly seen: ReadonlyMap<string, Seen>;
  // Of the same ones.
  readonly details: ReadonlyMap<string, SeenDetails>;
  // Those that are gone, or that the sign-in of this box cannot see. GitHub does not say which.
  readonly refused: ReadonlySet<string>;
  // Of its budget for an hour. Missing if it does not say.
  readonly left?: { readonly questions: number; readonly until: number };
}

const states = new Map<unknown, Seen['state']>([
  ['OPEN', 'open'],
  ['MERGED', 'merged'],
  ['CLOSED', 'closed'],
]);
const decisions = new Map<unknown, Seen['review']>([
  ['REVIEW_REQUIRED', 'required'],
  ['APPROVED', 'approved'],
  ['CHANGES_REQUESTED', 'changes'],
]);
const running = new Set<unknown>(['PENDING', 'EXPECTED']);
const refusals = new Set<unknown>(['NOT_FOUND', 'FORBIDDEN', 'INSUFFICIENT_SCOPES']);

const nodes = (value: unknown): readonly Readonly<Record<string, unknown>>[] =>
  list(record(value)['nodes']).map((one) => record(one));

const nameOr = (value: unknown, most: number): string | null =>
  typeof value === 'string' && value !== '' ? cutText(value, most) : null;

// Right after a push GitHub still tells of the commit before, and that says nothing of this one.
const isOfLastCommit = (one: Readonly<Record<string, unknown>>): boolean =>
  record(record(one['statusCheckRollup'])['commit'])['oid'] === one['headRefOid'];

const checksOf = (one: Readonly<Record<string, unknown>>): Seen['checks'] => {
  const { state, contexts } = record(one['statusCheckRollup']);
  if (typeof state !== 'string') return null;
  if (!isOfLastCommit(one) || running.has(state)) return 'running';
  if (state !== 'SUCCESS') return 'failed';
  // With all of them skipped it says so as well, though nothing was tested.
  return nodes(contexts).every(({ conclusion }) => conclusion === 'SKIPPED') ? null : 'passed';
};

// A repo that asks for no review has no decision. Then the last word of each reviewer counts.
const reviewOf = (one: Readonly<Record<string, unknown>>): Seen['review'] => {
  const decision = decisions.get(one['reviewDecision']);
  if (decision !== undefined) return decision;
  const last = new Map<unknown, Seen['review']>();
  for (const { state, author } of nodes(one['reviews'])) {
    const { login } = record(author);
    if (state === 'DISMISSED') last.delete(login);
    const said = decisions.get(state);
    if (said !== undefined) last.set(login, said);
  }
  const all = new Set(last.values());
  if (all.has('changes')) return 'changes';
  return all.has('approved') ? 'approved' : null;
};

const detailsIn = (value: unknown): SeenDetails => {
  const one = record(record(value)['pullRequest']);
  const asked = nodes(one['reviews'])
    .filter(({ state }) => state === 'CHANGES_REQUESTED')
    .map(({ submittedAt }) => Date.parse(String(submittedAt)))
    .filter((at) => Number.isFinite(at));
  return {
    ...seenTests(isOfLastCommit(one) && record(one['statusCheckRollup'])['contexts']),
    hasConflicts: one['mergeable'] === 'CONFLICTING',
    ...(one['mergeable'] === 'MERGEABLE' && { isMergeable: true }),
    ...(asked.length > 0 && { changesAt: Math.max(...asked) }),
  };
};

// `isHidden`: something of its tests could not be read.
const seenIn = (value: unknown, isHidden: boolean): Seen | undefined => {
  const one = record(record(value)['pullRequest']);
  const state = states.get(one['state']);
  if (state === undefined) return undefined;
  return {
    state,
    head: nameOr(one['headRefOid'], 300),
    title: nameOr(one['title'], 300),
    checks: checksOf(one) ?? (isHidden ? 'unknown' : null),
    review: reviewOf(one),
  };
};

const leftIn = (value: unknown): GithubAnswer['left'] => {
  const { remaining, resetAt } = record(value);
  const until = Date.parse(String(resetAt));
  return typeof remaining === 'number' && Number.isFinite(until)
    ? { questions: remaining, until }
    : undefined;
};

// What GitHub says of these, asked for in this order (`pull-request-question.ts`). Nothing if it
// did not answer the question. Whatever has another form than expected counts as not said.
export const pullRequestAnswer = (
  text: string,
  ids: readonly string[],
): GithubAnswer | undefined => {
  let whole: Readonly<Record<string, unknown>>;
  try {
    whole = record(JSON.parse(text));
  } catch {
    return undefined;
  }
  const data = record(whole['data']);
  if (Object.keys(data).length === 0) return undefined;
  const errors = list(whole['errors'])
    .map((error) => record(error))
    .map(({ type, path }) => ({ type, path: list(path) }));
  const no = new Set(errors.filter(({ type }) => refusals.has(type)).map(({ path }) => path[0]));
  const hidden = new Set(
    errors.filter(({ path }) => path.includes('statusCheckRollup')).map(({ path }) => path[0]),
  );
  const seen = new Map<string, Seen>();
  const details = new Map<string, SeenDetails>();
  const refused = new Set<string>();
  for (const [at, id] of ids.entries()) {
    const name = `p${String(at)}`;
    const found = seenIn(data[name], hidden.has(name));
    if (found) {
      seen.set(id, found);
      details.set(id, detailsIn(data[name]));
    } else if (no.has(name)) refused.add(id);
  }
  const left = leftIn(data['rateLimit']);
  return { seen, details, refused, ...(left && { left }) };
};
