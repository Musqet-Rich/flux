// `git diff` that gives the same whatever the settings of the person or the repo are, and starts
// nothing that they name. A link is shown and not followed. What is inside a repo in the repo is not
// looked at, as git would start another git there. Only this folder counts, and paths begin in it.
export const diffArgs = (...how: readonly string[]): string[] => [
  'diff',
  '--no-ext-diff',
  '--no-textconv',
  '--no-color',
  '--ignore-submodules=dirty',
  '--submodule=short',
  '--find-renames',
  '-l1000',
  '-O/dev/null',
  '--relative',
  ...how,
];
