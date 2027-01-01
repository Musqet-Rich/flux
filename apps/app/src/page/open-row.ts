// The row of the open session, or of the one at the head of its team, with all below it.
const rowIn = (list: Element): HTMLElement | null | undefined =>
  list.querySelector('.main[aria-current="true"]')?.closest<HTMLElement>('section > ul > li');

const buttonsIn = (row: Element): HTMLElement[] => [...row.querySelectorAll('button')];

interface Seen {
  row: Element;
  top: number;
}

// The other rows that are in sight, and where.
const inSight = (box: Element, own: Element): Seen[] => {
  const edges = box.getBoundingClientRect();
  return [...box.querySelectorAll('.row')].flatMap((row) => {
    const { top, bottom } = row.getBoundingClientRect();
    const isSeen = bottom > edges.top && top < edges.bottom && !own.contains(row);
    return isSeen ? [{ row, top }] : [];
  });
};

// How far most of them have gone, as one or the other can have moved by itself in the same change.
const shiftOf = (seen: readonly Seen[]): number => {
  const all = seen
    .filter(({ row }) => row.isConnected)
    .map(({ row, top }) => row.getBoundingClientRect().top - top);
  const like = (one: number): number => all.filter((other) => Math.abs(other - one) < 1).length;
  return all.toSorted((a, b) => like(b) - like(a))[0] ?? 0;
};

// Called just before `list` changes. What it gives back is called just after: if the row of the open
// session was made anew in another part, the focus that was in it goes along, and what else is in sight
// in `box`, which scrolls, stays where it was. At the very top the list just begins there as before.
export const openRow = (list: Element, box: Element | null): (() => void) => {
  const before = rowIn(list);
  const session = before?.dataset['session'];
  if (!before || session === undefined) return () => {};
  const at = buttonsIn(before).findIndex((button) => button === document.activeElement);
  const seen = box === null || box.scrollTop === 0 ? [] : inSight(box, before);
  return () => {
    const row = list.querySelector(`[data-session="${session}"]`);
    if (before.isConnected || row === null) return;
    if (at !== -1) buttonsIn(row)[at]?.focus({ preventScroll: true });
    if (box === null || seen.length === 0) return;
    // In whole pixels, as some browsers cut off the rest, and the list would creep up with each move.
    box.scrollTop = Math.round(box.scrollTop + shiftOf(seen));
  };
};
