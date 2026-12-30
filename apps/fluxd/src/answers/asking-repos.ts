import { sessionLog } from '../session/session-log.ts';
import { lookAtWorktree } from '../session/look-at-worktree.ts';
import { askingChanges } from './asking-changes.ts';
import { askingFiles } from './asking-files.ts';
import { inParts } from './in-parts.ts';
import type { Methods, ReadsFrom } from './reading.ts';
import { refusal as no } from './refusal.ts';

// The repos of this box, for an app that is to open a session in one, what the sessions have in their
// folders and have changed there, and what would go with the worktree of one, for an app that is to
// remove it.
export const askingRepos = (from: ReadsFrom): Methods => ({
  ...askingChanges(from),
  ...askingFiles(from),
  'box.repos': () => ({
    later: from.repos.list().then(({ repos: all, cut }) => ({
      parts: inParts(all).map((part) => (cut === true ? { repos: part, cut } : { repos: part })),
    })),
  }),
  'worktree.look': ({ session }) => {
    const { self, store, now, repos, hasCommand } = from;
    const parts = { box: self, log: store, now, repos, hasCommand };
    const log = sessionLog(parts, session);
    if (!log.created() || log.isDeleted() || !log.isOurs()) {
      return no('not_found', 'this box runs no such session');
    }
    return { later: lookAtWorktree(parts, log).then((look) => ({ parts: [look] })) };
  },
});
