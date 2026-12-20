// A stand-in for `gh api graphql` behind the PR poller (ADR 0045): it answers each batched query
// the way GitHub does, from the pull requests a test has set, by reading the query's own aliases
// (`r0: repository(owner: "o", name: "n") { p0: pullRequest(number: 1) … }`). Every query is
// kept, so a test can count the calls. A PR not set answers null with a NOT_FOUND error, as
// GitHub does for one that does not exist. The node shape follows the captured answer in fixtures/github.

export interface FakePr {
  state?: 'OPEN' | 'MERGED' | 'CLOSED';
  head?: string;
  // The rollup state; absent for a head with no checks yet.
  checks?: string;
  // The commit GitHub's rollup is for, when it is not the head (a rollup a push has not caught up
  // with).
  rollupFor?: string;
  failed?: string[];
  // Check runs that passed, and ones still running (no conclusion yet).
  passed?: string[];
  running?: string[];
  // Check runs GitHub skipped (a job whose condition was not met).
  skipped?: string[];
  labels?: string[];
  // `mergeable`; `MERGEABLE` when not set.
  mergeable?: string;
  // `mergeStateStatus`; `CLEAN` when not set.
  mergeState?: string;
  reviews?: { state: string; author: string; submittedAt: string }[];
  // The PR author's login; `agent` when not set.
  author?: string;
  // When labels were added (ISO times, oldest first), and the head's check suites: when each was
  // made, whether it has completed (not when unset), and whether another app's, with no workflow
  // run (a workflow run's when unset).
  labellings?: string[];
  suites?: { at: string; done?: boolean; app?: boolean }[];
}

export interface FakeGitHub {
  graphql: (query: string) => Promise<string>;
  queries: string[];
  set: (key: string, pr: FakePr) => void;
  // The PR answers null with a FORBIDDEN error, as one behind SSO the login cannot see does.
  forbid: (key: string) => void;
  // The next calls fail with this message instead of answering.
  fail: (message: string | null) => void;
  // What the answers say is left of the hour's budget, and when it resets.
  budget: (remaining: number, resetAt: string) => void;
}

const run = (name: string, conclusion: string | null): unknown => ({
  __typename: 'CheckRun',
  name,
  status: conclusion === null ? 'IN_PROGRESS' : 'COMPLETED',
  conclusion,
});

const checkSuite = (suite: { at: string; done?: boolean; app?: boolean }): unknown => ({
  createdAt: suite.at,
  status: suite.done === true ? 'COMPLETED' : 'QUEUED',
  workflowRun: suite.app === true ? null : { databaseId: 1 },
});

const node = (owner: string, name: string, number: number, pr: FakePr): unknown => ({
  number,
  url: `https://github.com/${owner}/${name}/pull/${number}`,
  state: pr.state ?? 'OPEN',
  author: { login: pr.author ?? 'agent' },
  headRefName: 'feature',
  headRefOid: pr.head ?? 'sha1',
  mergeable: pr.mergeable ?? 'MERGEABLE',
  mergeStateStatus: pr.mergeState ?? 'CLEAN',
  reviewDecision: null,
  labels: { nodes: (pr.labels ?? []).map((n) => ({ name: n })) },
  reviews: {
    nodes: (pr.reviews ?? []).map((r) => ({
      state: r.state,
      submittedAt: r.submittedAt,
      author: { login: r.author },
    })),
  },
  timelineItems: { nodes: (pr.labellings ?? []).map((createdAt) => ({ createdAt })) },
  statusCheckRollup:
    pr.checks === undefined
      ? null
      : {
          state: pr.checks,
          commit: {
            oid: pr.rollupFor ?? pr.head ?? 'sha1',
            checkSuites: { nodes: (pr.suites ?? []).map((suite) => checkSuite(suite)) },
          },
          contexts: {
            nodes: [
              ...(pr.failed ?? []).map((n) => run(n, 'FAILURE')),
              ...(pr.passed ?? []).map((n) => run(n, 'SUCCESS')),
              ...(pr.running ?? []).map((n) => run(n, null)),
              ...(pr.skipped ?? []).map((n) => run(n, 'SKIPPED')),
            ],
          },
        },
});

const repoPattern = /^(r\d+): repository\(owner: "([^"]+)", name: "([^"]+)"\)/u;
const prPattern = /(p\d+): pullRequest\(number: (\d+)\)/gu;

export const fakeGitHub = (): FakeGitHub => {
  const prs = new Map<string, FakePr>();
  const forbidden = new Set<string>();
  const queries: string[] = [];
  let failure: string | null = null;
  let rateLimit = { remaining: 4999, resetAt: '2026-12-04T21:00:00Z' };
  const answer = (query: string): string => {
    const data: Record<string, unknown> = { rateLimit: { ...rateLimit, cost: 1 } };
    const errors: unknown[] = [];
    for (const block of query.split(/(?=r\d+: repository\()/u).slice(1)) {
      const [, repoAlias = '', owner = '', name = ''] = repoPattern.exec(block) ?? [];
      const repo: Record<string, unknown> = {};
      for (const [, prAlias = '', number = ''] of block.matchAll(prPattern)) {
        const key = `${owner}/${name}#${number}`;
        const pr = prs.get(key);
        repo[prAlias] = pr === undefined ? null : node(owner, name, Number(number), pr);
        const type = forbidden.has(key) ? 'FORBIDDEN' : 'NOT_FOUND';
        if (pr === undefined) errors.push({ type, path: [repoAlias, prAlias], message: type });
      }
      data[repoAlias] = repo;
    }
    return JSON.stringify(errors.length === 0 ? { data } : { data, errors });
  };
  return {
    graphql: (query) => {
      queries.push(query);
      return failure === null ? Promise.resolve(answer(query)) : Promise.reject(new Error(failure));
    },
    queries,
    set: (key, pr) => {
      forbidden.delete(key);
      prs.set(key, pr);
    },
    forbid: (key) => {
      prs.delete(key);
      forbidden.add(key);
    },
    fail: (message) => {
      failure = message;
    },
    budget: (remaining, resetAt) => {
      rateLimit = { remaining, resetAt };
    },
  };
};
