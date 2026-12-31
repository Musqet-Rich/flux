import { lstatSync, realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';

import { onlyHereFirst } from './only-here-first.ts';

type Env = Readonly<Record<string, string | undefined>>;

// Without one of these V2 takes the place of the person who runs the test, or the public relay.
const folders = ['HOME', 'FLUX_DATA_DIR', 'FLUX_REPOS_DIR', 'FLUX_CLAUDE'] as const;

// Where it really is, also if it is not made yet. Throws for a link that leads nowhere, as whoever
// writes there makes it somewhere else.
const really = (path: string): string => {
  if (lstatSync(path, { throwIfNoEntry: false })) return realpathSync(path);
  return join(really(dirname(path)), basename(path));
};

const isIn = (folder: string, path: string): boolean => path.startsWith(folder + sep);

const whyNotThere = (folder: string, name: string, path: string | undefined): string[] => {
  if (path === undefined || path === '') return [`${name} is missing`];
  try {
    return isIn(folder, really(path)) ? [] : [`${name} is not in the folder of the test`];
  } catch {
    return [`${name} cannot be looked up`];
  }
};

const whyNotHere = (address: string | undefined): string[] =>
  /^http:\/\/127\.0\.0\.1:[1-9]\d*$/u.test(address ?? '')
    ? []
    : ['FLUX_RELAY_URL is not a relay on this machine'];

// All that is wrong with what V2 would be started with. Nothing if it can be started.
const whyNot = (folder: string, env: Env): string[] => {
  const real = realpathSync(folder);
  const isMadeUp = isIn(realpathSync(tmpdir()), real) && !isIn(real, realpathSync(homedir()));
  return [
    ...(isMadeUp ? [] : ['the folder of the test is none that is thrown away']),
    ...folders.flatMap((name) => whyNotThere(real, name, env[name])),
    ...whyNotHere(env['FLUX_RELAY_URL']),
    ...(env['NODE_OPTIONS'] === onlyHereFirst ? [] : ['V2 could reach other machines']),
  ];
};

export const v2Environment = {
  whyNot,
  // To be called directly ahead of every start.
  check: (folder: string, env: Env): void => {
    const all = whyNot(folder, env);
    if (all.length > 0) throw new TypeError(`V2 is not started: ${all.join(', ')}`);
  },
};
