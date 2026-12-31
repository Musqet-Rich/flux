import { join } from 'node:path';

// Where an installation puts what it makes (docs/architecture.md, "The installed program").
export interface Places {
  // The folder of the program, and what is in it.
  readonly program: string;
  readonly versions: string;
  readonly starter: string;
  readonly inForce: string;
  readonly list: string;
  // The folder for commands, and the command.
  readonly bin: string;
  readonly link: string;
  // Each folder on the way to these in the home folder, the outer ones first.
  readonly folders: readonly string[];
}

export const placesIn = (home: string): Places => {
  const local = join(home, '.local');
  const share = join(local, 'share');
  const program = join(share, 'fluxd');
  const bin = join(local, 'bin');
  return {
    program,
    versions: join(program, 'versions'),
    starter: join(program, 'fluxd'),
    inForce: join(program, 'in-force'),
    list: join(program, 'install-list'),
    bin,
    link: join(bin, 'fluxd'),
    folders: [local, share, program, bin],
  };
};
