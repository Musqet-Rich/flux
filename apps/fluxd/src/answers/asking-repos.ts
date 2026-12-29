import { inParts } from './in-parts.ts';
import type { Methods, ReadsFrom } from './reading.ts';

// The repos of this box, for an app that is to open a session in one.
export const askingRepos = ({ repos }: Pick<ReadsFrom, 'repos'>): Methods => ({
  'box.repos': () => ({
    later: repos.list().then(({ repos: all, cut }) => ({
      parts: inParts(all).map((part) => (cut === true ? { repos: part, cut } : { repos: part })),
    })),
  }),
});
