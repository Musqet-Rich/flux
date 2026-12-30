import { type GithubPullRequest, pullRequestId } from './pull-request-id.ts';

// One question for all of them, whatever repo they are in. It costs GitHub's budget no more than one
// about a single pull request.
const fields = `fragment Fields on PullRequest {
  title state headRefOid reviewDecision mergeable
  author { login }
  reviews(last: 30) { nodes { state submittedAt author { login } } }
  statusCheckRollup { state commit { oid }
    contexts(first: 100) { totalCount nodes { __typename
      ... on CheckRun { name status conclusion }
      ... on StatusContext { context state } } } }
}`;

const about = ({ owner, name, number }: GithubPullRequest, at: number): string =>
  `p${String(at)}: repository(owner: "${owner}", name: "${name}") { pullRequest(number: ${String(number)}) { ...Fields } }`;

// In GitHub's language, GraphQL. The answer has each under `p0`, `p1` and so on, in this order.
export const pullRequestQuestion = (ids: readonly string[]): string => {
  const each = ids.flatMap((id) => pullRequestId.parts(id) ?? []).map((one, at) => about(one, at));
  return `query { rateLimit { remaining resetAt } ${each.join(' ')} }\n${fields}`;
};
