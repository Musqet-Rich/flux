import type { PullRequest } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import { pullRequestId } from '../pull-requests/pull-request-id.ts';
import type { SessionLog } from './session-log.ts';

// The state of a session goes to every device again with each change of it, so it has an end.
const most = 50;

// The oldest go, those first that are not open any more: nothing is lost with them that is looked at.
const latest = (all: readonly PullRequest[]): readonly PullRequest[] => {
  if (all.length <= most) return all;
  const at = Math.max(
    all.findIndex(({ state }) => state !== 'open'),
    0,
  );
  return latest(all.toSpliced(at, 1));
};

// The agent says that it opened a pull request at this address, or a closed one again. Nothing if that
// is none on GitHub, if the session has it already, or if one that is opened again is not its own.
export const publishedEntry = (
  log: SessionLog,
  { address, again = false }: { readonly address: string; readonly again?: boolean },
): Draft | undefined => {
  const id = pullRequestId.of(address);
  if (id === undefined) return undefined;
  const all = log.state()?.pullRequests ?? [];
  const known = all.find((one) => pullRequestId.isSame(one.id, id));
  const isNew = again ? known?.state === 'closed' : known === undefined;
  if (!isNew) return undefined;
  const open: PullRequest = { ...(known ?? { id, waits: false }), state: 'open' };
  return log.change({ pullRequests: [...latest([...all.filter((one) => one !== known), open])] });
};
