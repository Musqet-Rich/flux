import { inBatches } from '../repos/in-batches.ts';
import { asNew } from './as-new.ts';
import { newFiles } from './new-files.ts';
import type { PathBytes } from './path-text.ts';
import type { Counts } from './read-counts.ts';
import type { Row } from './read-rows.ts';

// Of the new files, to count their lines: in one, and in all.
const mostEach = 1_048_576;
const mostRead = 32 * 1_048_576;

// The lines of files that git does not know yet. Those that there is no room for stay uncounted.
export const countNew = async (
  folder: string,
  rows: readonly Row[],
): Promise<Map<PathBytes, Counts & Pick<Row, 'type'>>> => {
  let left = mostRead;
  const counted = await inBatches(rows, 8, async ({ path }) => {
    const file = left > 0 ? await newFiles.read(folder, path, mostEach) : undefined;
    left -= file?.data.length ?? 0;
    return [
      path,
      file ? { ...asNew.counts(file), ...(file.type && { type: file.type }) } : {},
    ] as const;
  });
  return new Map(counted);
};
