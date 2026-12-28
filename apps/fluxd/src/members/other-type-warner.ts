import type { OtherType } from './one-type.ts';

// Says once for each member that somebody gives it another type. Every later list from there has
// that record too.
export const otherTypeWarner = (
  warn: (sentence: string) => void,
): ((ignored: readonly OtherType[]) => void) => {
  const said = new Set<string>();
  return (ignored) => {
    for (const { from, id } of ignored) {
      if (said.has(id)) continue;
      said.add(id);
      warn(
        `member ${from} gives member ${id} another type than this box has for it; that is ignored.`,
      );
    }
  };
};
