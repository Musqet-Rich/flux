import type { Counts } from './read-counts.ts';
import type { NewFile } from './new-files.ts';

// As git does: one with a zero byte near its start is not text.
const isBinary = ({ data }: NewFile): boolean => data.slice(0, 8000).includes('\0');

const linesOf = (data: string): number =>
  data === '' ? 0 : data.split('\n').length - Number(data.endsWith('\n'));

// git does not compare a file that it does not know yet, so this is done here, in its words.
const counts = (file: NewFile): Counts => {
  if (file.type === 'repo' || file.isCut) return {};
  return isBinary(file) ? { binary: true } : { added: linesOf(file.data), removed: 0 };
};

const patch = (file: NewFile): string => {
  const { data, isCut } = file;
  if (data === '') return '';
  if (isBinary(file)) return 'Binary files differ';
  const isEnded = data.endsWith('\n');
  const text = (isEnded ? data.slice(0, -1) : data).replaceAll('\n', '\n+');
  const end = isEnded || isCut ? '' : '\n\\ No newline at end of file';
  return `@@ -0,0 +1,${String(linesOf(data))} @@\n+${text}${end}`;
};

export const asNew: { counts: typeof counts; patch: typeof patch } = { counts, patch };
