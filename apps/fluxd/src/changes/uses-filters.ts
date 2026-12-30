import type { Look } from './look-into.ts';

// Any file that a filter is named for, wherever its repo names it. What has none, or `-filter`, is
// taken out. git only reads for this and runs no filter.
const args: readonly string[] = [
  'ls-files',
  '-z',
  '--',
  '.',
  ':(exclude,attr:!filter)',
  ':(exclude,attr:-filter)',
];

// Whether the folder has files that git keeps through a filter, as Git LFS does. Without the filter
// such a file is not what git has of it, so it may be listed though nobody changed it. If git does
// not say, the list is still worth having, so this is no failure.
export const usesFilters = async ({
  run,
  hasFilters,
}: Pick<Look, 'run' | 'hasFilters'>): Promise<boolean> => {
  if (!hasFilters) return false;
  const { how, output, isCut } = await run(args, 1);
  return how === 'done' && (output !== '' || isCut === true);
};
