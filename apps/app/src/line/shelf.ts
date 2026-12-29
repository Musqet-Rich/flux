// One place that outlives the page, for one value. All that the rest knows of the browser's storage.
export interface Shelf {
  // Nothing if nothing was ever put there.
  read: () => Promise<unknown>;
  // Puts there what `next` makes of what is there, and gives it back. Nobody comes in between, not
  // even another tab.
  change: (next: (now: unknown) => unknown) => Promise<unknown>;
}

// Puts a value where nobody else does, and gives what comes back of it. Nothing of it is left.
export type Trial = (value: unknown) => Promise<unknown>;
