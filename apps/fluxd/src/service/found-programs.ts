import { spawnSync } from 'node:child_process';

import { findProgram } from '../find-program.ts';
import type { ServiceSettings } from './service-file.ts';

const names = ['claude', 'git', 'gh'] as const;

// The programs that the service gets to see, each with its path or nothing if there is none.
export type FoundPrograms = Readonly<Record<(typeof names)[number], string | undefined>> & {
  // `null` if that could not be found out, as the program itself is not whole.
  readonly node: string | null | undefined;
};

// Which Node it takes only the starter knows, so that is asked, as launchd would start it.
const nodeOf = (starter: string, home: string, path: string): FoundPrograms['node'] => {
  const { status, stdout } = spawnSync(starter, ['service', 'node'], {
    encoding: 'utf8',
    cwd: '/',
    env: { HOME: home, PATH: path },
  });
  if (status === 0) return stdout.trim();
  return status === 1 ? undefined : null;
};

const look = (
  starter: string,
  { home, env }: Pick<ServiceSettings, 'home' | 'env'>,
): FoundPrograms => {
  const path = env['PATH'] ?? '';
  const [claude, git, gh] = names.map((name) => findProgram(name, path));
  return { node: nodeOf(starter, home, path), claude, git, gh };
};

const without: Readonly<Record<keyof FoundPrograms, string>> = {
  node: 'fluxd cannot start without one that is new enough',
  claude: 'so no session with Claude Code can work',
  git: 'so there are no repos',
  gh: 'so there are no pull requests',
};

// A line for each, which says plainly what is not there.
const lines = (found: FoundPrograms): string => {
  const all = (['node', ...names] as const).map((name) => {
    const program = found[name];
    if (program === null) return `  ${name}: not looked for, as fluxd has to be installed again\n`;
    return `  ${name}: ${program ?? `NOT FOUND, ${without[name]}`}\n`;
  });
  const isAll = Object.values(found).every((program) => typeof program === 'string');
  const mend = `If one is installed and not found, type \`fluxd service install\` in a terminal that finds it.\n`;
  return `The service finds:\n${all.join('')}${isAll ? '' : mend}`;
};

export const foundPrograms: typeof look & { lines: typeof lines } = Object.assign(look, { lines });
