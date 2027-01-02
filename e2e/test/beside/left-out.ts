import type { LeftOut } from './look-at.ts';

// What is not compared byte by byte, each with the reason. A program that runs writes some of its own
// files whenever it likes, and whoever acts changes what is its own.

const uuid = String.raw`[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}`;
const git = String.raw`^home/repos/web/\.git/`;

const ofGit = (branches: string, records: string): LeftOut[] => [
  {
    path: new RegExp(`${git}(?:logs/)?refs/heads/${branches}`, 'u'),
    why: 'the branches of whoever acts. All others are compared',
  },
  {
    path: new RegExp(`${git}worktrees/${records}$`, 'u'),
    why: 'what git notes about the worktrees of whoever acts. Of the others it is compared',
  },
];

interface Acts {
  readonly v2Acts: readonly LeftOut[];
  readonly v3Acts: readonly LeftOut[];
}

export const leftOut: Acts & { asServices: Acts } = {
  // V3 has to be the same.
  v2Acts: [
    { path: /^home\/\.flux$/u, why: 'the data folder of V2' },
    { path: /^programs-of-v2$/u, why: 'the pretend agent of V2, which the test puts there' },
    ...ofGit('v2/', uuid),
    {
      path: /^home\/\.claude\/projects\/of-v2$/u,
      why: 'the pretend agent of V2 keeps its sessions there. All other records are compared',
    },
    {
      path: /^data\/push\.db-(?:shm|wal)$/u,
      why: 'fluxd notes there how far it has looked for something to ring for',
      // As long as fluxd runs.
      isThere: true,
    },
    {
      path: /^data\/last-awake$/u,
      why: 'fluxd notes there every so often that it runs, the first time at its start',
      isThere: true,
    },
    {
      path: /^data\/last-awake\.new$/u,
      why: 'there for a moment, before it takes the place of that',
    },
  ],
  // V2 has to be the same.
  v3Acts: [
    { path: /^data$/u, why: 'the data folder of V3' },
    // git names it after the folder it was made in, before that went to its place.
    ...ofGit('flux-', `-making-${uuid}-${uuid}`),
    {
      path: /^home\/\.claude\/projects\/made-up$/u,
      why: 'the pretend agent of V3 keeps its sessions there. All other records are compared',
    },
  ],
  // These as well, if the two are installed as services.
  asServices: {
    v2Acts: [
      {
        path: /^data\/fluxd-output\.txt$/u,
        why: 'fluxd says there what it would say at a terminal',
        isThere: true,
      },
    ],
    v3Acts: [
      { path: /^the program$/u, why: 'where V3 is installed' },
      {
        path: /^home\/\.flux\/flux-daemon\.log$/u,
        why: 'the daemon of V2 says there what it would say at a terminal',
        isThere: true,
      },
      {
        path: /^home\/\.flux\/flux\.sqlite(?:-shm|-wal)?$/u,
        why: 'V2 writes there whenever it likes while a turn goes on. Its list of sessions is asked for, and in the end the turn has to end',
        isThere: true,
      },
    ],
  },
};
