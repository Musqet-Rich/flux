import type { LineEvents } from '../connection/seam.ts';
import type { Home } from './home.ts';
import type { Trouble } from './trouble.ts';

export interface RelayLineOptions {
  home: Home;
  events: LineEvents;
  avoid: readonly string[];
  trouble: (trouble: Trouble) => void;
  // One for all lines of the app, one after the other.
  caution: Caution;
}

export interface Caution {
  // The line before ended and the others had not all answered. A box that was removed can bring that
  // about each time, so the others are now asked before any box is given the line.
  asksFirst: boolean;
  // How long a box has until its line is up.
  untilUp: number;
}
