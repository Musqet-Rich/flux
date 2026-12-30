import { askingChanges } from './asking-changes.ts';
import { askingFiles } from './asking-files.ts';
import { inParts } from './in-parts.ts';
import type { Methods, ReadsFrom } from './reading.ts';

// The repos of this box, for an app that is to open a session in one, and what the sessions have
// in their folders and have changed there.
export const askingRepos = (from: ReadsFrom): Methods => ({
  ...askingChanges(from),
  ...askingFiles(from),
  'box.repos': () => ({
    later: from.repos.list().then(({ repos: all, cut }) => ({
      parts: inParts(all).map((part) => (cut === true ? { repos: part, cut } : { repos: part })),
    })),
  }),
});
