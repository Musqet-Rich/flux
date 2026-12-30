// A part of an answer that is as long as it may be, and no longer.
export interface Part {
  readonly text: string;
  // The lowest goes first, and among equal ones the oldest.
  readonly rank: number;
  readonly at: number;
}

// Those that fit into so many characters, each with the end of its line. One that is too long does not
// keep a shorter one out. None is cut: whoever asks says what is missing.
export const fitParts = <P extends Part>(parts: readonly P[], room: number): ReadonlySet<P> => {
  const taken = new Set<P>();
  let left = room;
  for (const part of parts.toSorted((a, b) => a.rank - b.rank || a.at - b.at)) {
    const size = part.text.length + 1;
    if (size > left) continue;
    left -= size;
    taken.add(part);
  }
  return taken;
};
