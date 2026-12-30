import type { RefusedCode } from '@flux/protocol';

import { pullRequestId } from '../pull-requests/pull-request-id.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { whyWorktreeStays } from './why-worktree-stays.ts';

// What there is to look at.
interface Its {
  readonly folder: string | undefined;
  // Its pull requests that were neither merged nor closed when they were last seen.
  readonly requests: readonly string[];
}

export interface LookedAt extends Its {
  // Why the context may not be cleared, if it may not.
  readonly why: RefusedCode | undefined;
}

// The answer has to stay small enough for GitHub, which 25 surely is.
const atOnce = 25;

const itsOf = (log: SessionLog): Its => ({
  folder: whyWorktreeStays.had(log)?.folder,
  requests: (log.state()?.pullRequests ?? [])
    .filter(({ state }) => state !== 'merged' && state !== 'closed')
    .map(({ id }) => id),
});

const isNothing = ({ folder, requests }: Its): boolean =>
  folder === undefined && requests.length === 0;

const whyFolder = async (
  { repos }: Pick<SessionParts, 'repos'>,
  { folder }: Its,
): Promise<RefusedCode | undefined> => {
  if (folder === undefined) return undefined;
  try {
    return (await repos.isClean(folder)) ? undefined : 'uncommitted';
  } catch {
    // git could not say.
    return 'not_possible';
  }
};

const whyRequests = async (
  { github }: Pick<SessionParts, 'github'>,
  { requests }: Its,
): Promise<RefusedCode | undefined> => {
  const isReadable = requests.every((id) => pullRequestId.parts(id) !== undefined);
  if (!isReadable || requests.length > atOnce) return 'pull_request_unknown';
  const answer = await github.ask(requests);
  if (typeof answer === 'string') return 'pull_request_unknown';
  const states = new Set(requests.map((id) => answer.seen.get(id)?.state));
  if (states.has('open')) return 'pull_request_open';
  return states.has(undefined) ? 'pull_request_unknown' : undefined;
};

// Looks at what would be lost if the agent of a session forgot all it knows (6-director, 3.2): changes in
// its worktree that nobody but it can explain, and a pull request that is still open. GitHub is asked at
// this moment, as what the log says of it is older. Never rejects.
const look = async (
  parts: Pick<SessionParts, 'repos' | 'github'>,
  log: SessionLog,
): Promise<LookedAt> => {
  const its = itsOf(log);
  // GitHub can take half a minute, and git is to say how the files are after that.
  const requests = its.requests.length === 0 ? undefined : await whyRequests(parts, its);
  return { ...its, why: (await whyFolder(parts, its)) ?? requests };
};

// Whether nothing has come to it since.
const isOf = ({ folder, requests }: LookedAt, log: SessionLog): boolean => {
  const now = itsOf(log);
  return now.folder === folder && now.requests.every((id) => requests.includes(id));
};

export const lookBeforeFresh = {
  look,
  isOf,
  hasNothing: (log: SessionLog): boolean => isNothing(itsOf(log)),
};
