import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';

// GraphQL documents for the watched pull requests, across any number of repositories
// (ADR 0045 § 3): each repository once under an alias (`r0`, `r1`, …), each of its PRs under
// another (`p0`, `p1`, …), all sharing one fragment. `rateLimit` rides along so the poller can
// pause before the budget runs out. Owner and name are safe to inline: `prPollerRef` admits only the
// characters GitHub allows in them.

// What one PR costs in nodes: itself, up to 20 labels, the last 30 reviews (a PR author's thread
// replies count among them), its last 5 labellings, the check rollup of its head with the commit
// it is for, that commit's last 10 check suites with their workflow runs, and up to 50 checks in
// it. 25 PRs stay far below GitHub's 500,000-node limit and cost the one point a query is charged
// at minimum; past that the poller splits into more queries.
const maxPerQuery = 25;

const fields = `fragment PrFields on PullRequest {
  number url state author { login } headRefName headRefOid mergeable mergeStateStatus reviewDecision
  labels(first: 20) { nodes { name } }
  reviews(last: 30) { nodes { state submittedAt author { login } } }
  timelineItems(last: 5, itemTypes: [LABELED_EVENT]) { nodes { ... on LabeledEvent { createdAt } } }
  statusCheckRollup { state
    commit { oid checkSuites(last: 10) { nodes { createdAt status workflowRun { databaseId } } } }
    contexts(first: 50) { nodes { __typename
      ... on CheckRun { name status conclusion }
      ... on StatusContext { context state } } } }
}`;

export interface QuerySlot {
  repo: string;
  pr: string;
  ref: PrRef;
}

export interface PrQuery {
  query: string;
  slots: QuerySlot[];
}

const byRepo = (refs: PrRef[]): Map<string, PrRef[]> => {
  const repos = new Map<string, PrRef[]>();
  for (const ref of refs) {
    const repo = prPollerRef.repoOf(ref).toLowerCase();
    repos.set(repo, [...(repos.get(repo) ?? []), ref]);
  }
  return repos;
};

const build = (refs: PrRef[]): PrQuery => {
  const slots: QuerySlot[] = [];
  const blocks = [...byRepo(refs).values()].map((group, r) => {
    const [first] = group;
    const prs = group.map((ref, p) => {
      slots.push({ repo: `r${r}`, pr: `p${p}`, ref });
      return `p${p}: pullRequest(number: ${ref.number}) { ...PrFields }`;
    });
    const owner = first?.owner ?? '';
    const name = first?.name ?? '';
    return `r${r}: repository(owner: "${owner}", name: "${name}") { ${prs.join(' ')} }`;
  });
  const query = `query { rateLimit { remaining resetAt cost } ${blocks.join(' ')} }\n${fields}`;
  return { query, slots };
};

// The watch list in as few documents as the cap allows, in the order given.
export const prPollerQuery = (refs: PrRef[]): PrQuery[] => {
  const queries: PrQuery[] = [];
  for (let start = 0; start < refs.length; start += maxPerQuery) {
    queries.push(build(refs.slice(start, start + maxPerQuery)));
  }
  return queries;
};
