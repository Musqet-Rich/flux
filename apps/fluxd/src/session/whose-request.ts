import { pullRequestId } from '../pull-requests/pull-request-id.ts';
import { team } from '../team/team.ts';
import type { ToolPlace } from './flux-tool.ts';
import { quotedTitle } from './quoted-title.ts';

const look = 'With "look" you see how it stands.';

// Why a session may not wait for a pull request that it does not have: another open one has it, and is
// told what becomes of it. So nobody is woken twice for one result. Nothing if no other has it.
export const whoseRequest = ({ store, log }: ToolPlace, id: string): string | undefined => {
  const other = store
    .values('session.state')
    .filter(({ session }) => session !== log.session)
    .filter(({ body }) => (body.pullRequests ?? []).some((one) => pullRequestId.isSame(one.id, id)))
    .flatMap(({ session = '' }) => team.row(store, session) ?? [])
    .find((row) => team.isOpen(row));
  if (!other) return undefined;
  const title = quotedTitle(other.title, ' ');
  const mine = team.row(store, log.session);
  if (mine !== undefined && team.leads(store, mine, other)) {
    const whom = other.reportsTo === mine.session ? 'Your Builder' : 'The session of your team';
    return `${whom}${title} has it, waits for it and reports on it. Ask it to with \`flux_send\` if it does not. ${look}`;
  }
  return `The session${title} has it, and only that one can wait for it. ${look}`;
};
