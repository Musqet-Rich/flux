import type { Github } from '../src/pull-requests/open-github.ts';

// Of a box without `gh`.
export const noGithub: Pick<Github, 'ask'> = { ask: () => Promise.resolve('no_program') };
