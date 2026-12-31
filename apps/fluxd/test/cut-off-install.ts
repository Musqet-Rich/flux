import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { installWorld, type InstallWorld } from './install-world.ts';

// Whoever changes the installation counts anew, so that no step is left out. Up to the first here all is
// in the folder for temp files.
const first = 29;
const last = 142;
const lastThatTakesRoom = 24;

// All from the one to the other, some in each part and from everywhere.
const inParts = (from: number, to: number, many: number): { first: number; steps: number[] }[] =>
  Array.from({ length: many }, (_, part) => ({
    first: from + part,
    steps: Array.from({ length: to - from + 1 }, (_step, at) => from + at).filter(
      (step) => (step - from) % many === part,
    ),
  }));

// What is outside the folder of the program and not in the list. Before the list there are only folders.
const unnamed = ({ places, home }: InstallWorld): string[] => {
  const { list, program, folders, bin } = places;
  const lines = existsSync(list) ? readFileSync(list, 'utf8').split('\n') : [];
  const named = new Set(lines.map((line) => line.replace(/^\w+ /u, '')));
  const early = new Set(folders.filter((folder) => folder !== bin));
  return readdirSync(home, { recursive: true, encoding: 'utf8' })
    .map((name) => join(home, name))
    .filter((path) => !path.startsWith(`${program}/`))
    .filter((path) => !named.has(path) && !early.has(path));
};

export interface CutOff {
  readonly world: InstallWorld;
  readonly code: number | null;
  readonly signal: string | null;
  readonly error: string;
  readonly unnamed: readonly string[];
  // Whether fluxd was installed by then.
  readonly isDone: boolean;
}

const cutOff = async (
  installer: string,
  how: { readonly killAt: number } | { readonly fullFrom: number },
): Promise<CutOff> => {
  const world = await installWorld(installer);
  const { code, signal, error } = await world.direct(how);
  const isDone = existsSync(world.places.inForce);
  return { world, code, signal, error, unnamed: unnamed(world), isDone };
};

export const cutOffInstall = {
  counted: `${String(last)} steps, ${String(lastThatTakesRoom)} that take room`,
  kills: inParts(first - 1, last, 12),
  full: inParts(1, lastThatTakesRoom, 4),
  at: cutOff,
};
