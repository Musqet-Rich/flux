// Where a row that is dragged would go: beside another one.
export interface DropMark {
  session: string;
  beside: string;
  side: 'before' | 'after';
}

// `rows`: those among which it can go, in their order, and where the middle of each is on screen.
export const dropMark = (
  session: string,
  rows: readonly { session: string; middle: number }[],
  y: number,
): DropMark | undefined => {
  const others = rows.filter((row) => row.session !== session);
  const next = others.find(({ middle }) => middle > y);
  if (next !== undefined) return { session, beside: next.session, side: 'before' };
  const last = others.at(-1);
  return last === undefined ? undefined : { session, beside: last.session, side: 'after' };
};
