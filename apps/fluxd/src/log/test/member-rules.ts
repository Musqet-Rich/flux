// What one box thinks of the others. A small stand-in for the rules of 3-security, 2.4: whoever is
// named as removed, by anyone, is out for good. The real ones can take its place in the model.
export interface MemberRules {
  serves: (box: string) => boolean;
  remove: (box: string) => void;
  // What two boxes tell each other before anything else, and whenever it changes.
  records: () => string[];
  hear: (records: readonly string[]) => void;
}

export const memberRules = (): MemberRules => {
  const removed = new Set<string>();
  return {
    serves: (box) => !removed.has(box),
    remove: (box) => {
      removed.add(box);
    },
    records: () => [...removed],
    hear: (records) => {
      for (const box of records) removed.add(box);
    },
  };
};
