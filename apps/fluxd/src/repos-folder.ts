import { isAbsolute } from 'node:path';

// The folder that holds the repos of this box: FLUXD_REPOS, or else the home folder.
export const reposFolder = (
  env: NodeJS.ProcessEnv,
  home: string,
  warn: (sentence: string) => void,
): string => {
  const chosen = env['FLUXD_REPOS'] ?? '';
  if (chosen === '') return home;
  if (isAbsolute(chosen)) return chosen;
  warn('FLUXD_REPOS is not a whole path, so the repos are looked for in the home folder.');
  return home;
};
