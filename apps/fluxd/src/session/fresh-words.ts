import type { CommandResult, SessionRow } from '@flux/protocol';
import { commands } from '@flux/protocol';

import { pullRequestId } from '../pull-requests/pull-request-id.ts';
import { team } from '../team/team.ts';
import type { ToolPlace } from './flux-tool.ts';
import { sendTargets } from './send-targets.ts';
import { waitingWords } from './waiting-words.ts';

// Only by their numbers: what is in the log of them came from the agent, or from GitHub.
const requestsOf = ({ state }: SessionRow): string => {
  const numbers = (state?.pullRequests ?? [])
    .filter((one) => one.state !== 'merged' && one.state !== 'closed')
    .flatMap(({ id }) => pullRequestId.parts(id)?.number ?? [])
    .map((number) => ` #${String(number)}`);
  return numbers.join(',');
};

const nothing = 'Nothing was cleared.';
// To have it finish something would start it again, and that is not for its manager to want.
const leaveIt = 'The operator stopped it, so leave it unless they ask.';

// Why the context was not cleared, and what to do. Nothing for a reason that any order can have.
const whyNot = (place: ToolPlace, row: SessionRow, code: string): string | undefined => {
  const now = team.row(place.store, row.session) ?? row;
  const isStopped = sendTargets.isStopped(place, row.session);
  switch (code) {
    case 'in_turn':
      return `${nothing} It is at work, or something that it left running still is. ${isStopped ? leaveIt : 'Wait for its report, or send this without "fresh".'}`;
    case 'messages_wait':
      return `${nothing} ${waitingWords(place, now, 'leave them, and try again once it has worked on them.')}`;
    case 'uncommitted':
      return `${nothing} Its worktree has changes or new files without a commit, and only it knows what they are for. ${isStopped ? leaveIt : 'Have it commit them first.'}`;
    case 'pull_request_open':
      return `${nothing} A pull request of it is still open:${requestsOf(now)}. Wait until it is merged or closed, or open another session for the work.`;
    case 'pull_request_unknown':
      return `${nothing} GitHub did not say whether a pull request of it is still open:${requestsOf(now)}. Try it once more, and if that fails too, tell the operator.`;
    default:
      return undefined;
  }
};

// What came of the clearing, once the order is done.
const cleared = (
  { store, silentOnRequests }: ToolPlace,
  { session, agent }: SessionRow,
  result: CommandResult,
): string => {
  const { answer } = result;
  if (!commands.isAnswer('session.send', answer)) return '';
  if (!answer.cleared) return ' There was nothing to clear, as it had read nothing yet.';
  const { folder, branch } = team.row(store, session)?.state ?? {};
  const isOwn = typeof folder === 'string' && typeof branch === 'string';
  const where = isOwn
    ? ''
    : ' It has no worktree of its own, so nobody looked for changes without a commit.';
  const requests = silentOnRequests.includes(agent)
    ? ' Its kind of agent does not say which pull requests it opened, so nobody looked for an open one.'
    : '';
  return ` Its context was cleared, so of all before it knows nothing.${where}${requests}`;
};

export const freshWords = { whyNot, cleared };
