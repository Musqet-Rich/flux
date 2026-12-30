import type { LineEvents, OpenLine } from '../pretend-line.ts';

// What the shared checks run against: a pretend fluxd, or a real one in a folder of its own. They
// open sessions and change settings, so never one that somebody uses.
export interface Bench {
  // The seam of the app, or only this half of it.
  open: (events: LineEvents) => OpenLine;
  // The box that is reached by it.
  box: string;
  // The name of an agent that does what `long` and any other message ask.
  agent: string;
  // A message on which the agent writes and uses tools, by turns, until it is stopped.
  long: string;
  // A message on which it gives the person a file. In a folder of `changed` it is always there.
  give: string;
  // Gives a folder of the box with a repo in it, in which something has changed since its last commit.
  // There is a folder with a file, a link, and a `node_modules/a.js` that git ignores.
  changed?: (() => Promise<string> | string) | undefined;
  // Another box of the network, if there is one that can be told to sleep.
  sleeper?: Sleeper | undefined;
  // Milliseconds until something that has not happened counts as missing.
  patience?: number | undefined;
}

export interface Sleeper {
  box: string;
  sleep: () => Promise<void> | void;
  wake: () => Promise<void> | void;
}
