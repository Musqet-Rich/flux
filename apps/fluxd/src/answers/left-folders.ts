import type { LeftFolder } from '@flux/protocol';
import { ids } from '@flux/protocol';
import { basename, sep } from 'node:path';

import { sessionNames } from '../session/session-names.ts';
import type { ReadsFrom } from './reading.ts';
import { sessionRows } from './session-rows.ts';

// Each by the name that its agent knows the session by, which is also in that of the folder.
const byName = <T extends { session?: string | undefined }>(all: readonly T[]): Map<string, T> =>
  new Map(all.map((one) => [sessionNames.forAgent(one.session ?? ''), one]));

// The worktrees that no session of this box works in any more, the oldest first: of one that was erased
// or went to another box. One that was deleted keeps its own until it is erased, as it can be brought
// back. Never rejects because of a folder.
export const leftFolders = async ({
  self,
  store,
  repos,
}: Pick<ReadsFrom, 'self' | 'store' | 'repos'>): Promise<LeftFolder[]> => {
  const standing = await repos.standing();
  // Only now, so that no worktree is made in between.
  const ours = sessionRows(store).filter(({ owner }) => owner === self);
  // Also if a session was opened in a folder inside, as that would go with it.
  const named = new Set(ours.flatMap(({ state }) => (state?.folder ?? '').split(sep)));
  const making = new Set(
    ours
      .filter(({ state }) => state?.doing === 'worktree')
      .map(({ session }) => sessionNames.forAgent(session)),
  );
  const deleted = byName(store.values('session.deleted').filter(({ body }) => body.deleted));
  const moved = byName(store.values('session.owner').filter(({ body }) => body.box !== self));
  return standing
    .filter(({ folder, session }) => !named.has(basename(folder)) && !making.has(session))
    .map(({ folder, session, changed }) => {
      const end = deleted.get(session) ?? moved.get(session);
      const since = end ? store.toOurs(ids.boxOf(end.log), end.time) : changed;
      return { path: folder, since: Math.max(0, Math.floor(since)) };
    })
    .toSorted((one, other) => one.since - other.since);
};
