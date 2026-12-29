export interface KeptTrying {
  now: (session: string) => void;
  // Those that went wrong the last time.
  again: () => void;
}

// Does something for a session. What goes wrong, as with a full disk, is told to `trouble`, and is
// not forgotten.
export const keepTrying = (
  act: (session: string) => void,
  trouble: (error: unknown) => void,
): KeptTrying => {
  const failed = new Set<string>();
  const now = (session: string): void => {
    failed.delete(session);
    try {
      act(session);
    } catch (error) {
      failed.add(session);
      trouble(error);
    }
  };
  return {
    now,
    again: () => {
      // What goes wrong once more is for the next time.
      const all = new Set(failed);
      for (const session of all) now(session);
    },
  };
};
