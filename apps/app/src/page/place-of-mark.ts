import type { DropMark } from './drop-mark.ts';

// Which place a mark is, counted without the row itself. None if one of the two is no longer there.
export const placeOfMark = (mark: DropMark, rows: readonly string[]): number | undefined => {
  const others = rows.filter((session) => session !== mark.session);
  const at = others.indexOf(mark.beside);
  if (at === -1 || others.length === rows.length) return undefined;
  return mark.side === 'before' ? at : at + 1;
};
