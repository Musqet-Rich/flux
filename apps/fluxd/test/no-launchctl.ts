import { fileURLToPath } from 'node:url';

// launchd knows one service of fluxd's for each user, and not one for each test, and it goes on with it after
// the test. So no fluxd that a test makes or starts ever holds the real launchctl.

const real = '/bin/launchctl';
const program = fileURLToPath(new URL('no-launchctl.sh', import.meta.url));

// The modules that name the real one. `no-launchctl.test.ts` finds one that is not in here.
const places = ['install/run-install.ts', 'remove/remove-here.ts', 'terminal/run-command.ts'];

// The text of a program, with what refuses in place of the real one.
const takenOutOf = (text: string): string => {
  if (!text.includes(real))
    throw new TypeError(`it does not name ${real}, so look where it is now`);
  return text.replaceAll(real, JSON.stringify(program).slice(1, -1));
};

// Whether this file of the sources, by its path or its address, names the real one.
const isIn = (file: string): boolean =>
  places.some((place) => file.endsWith(`/fluxd/src/${place}`));

export const noLaunchctl = {
  real,
  program,
  places,
  takenOutOf,
  isIn,
  // For the sources that run in the process of the tests (vitest.config.ts).
  plugin: {
    name: 'no-launchctl',
    enforce: 'pre' as const,
    transform: (text: string, file: string): string | undefined =>
      isIn(file) ? takenOutOf(text) : undefined,
  },
};
