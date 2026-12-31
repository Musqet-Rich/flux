import { delimiter, isAbsolute } from 'node:path';

// Where every system has its own programs.
const systems = ['/usr/bin', '/bin'];

const withoutRelative = (path = ''): string => {
  const folders = path.split(delimiter).filter((folder) => isAbsolute(folder));
  // Without any it would be the folder one is in again, for some shells also without a PATH.
  return (folders.length > 0 ? folders : systems).join(delimiter);
};

// The environment that fluxd was started with, as all that it starts gets it: git, `gh`, the agents
// and the commands of the operator. A part of the PATH that depends on the folder one is in is left
// out, as it would have a program of a repo run in place of the person's.
export const cleanEnv = (given: NodeJS.ProcessEnv): Record<string, string> =>
  Object.fromEntries(
    Object.entries({ ...given, PATH: withoutRelative(given['PATH']) }).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, value]],
    ),
  );
