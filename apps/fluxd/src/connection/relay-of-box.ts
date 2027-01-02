import type { LogStore } from '../log/log-store.ts';
import type { Arrival } from './arrival.ts';
import type { RelayLineOptions } from './relay-line.ts';
import { RelayLine } from './relay-line.ts';

export interface RelayOfBoxOptions extends Omit<RelayLineOptions, 'relay'> {
  // Where this box is to be reached, as it is now. Only the first is used, as the front door has
  // one room at a time.
  relays: () => readonly string[];
  store: Pick<LogStore, 'watch'>;
  // Is told where this box is.
  arrival: Pick<Arrival, 'at' | 'look'>;
}

// The app that has just chosen another relay is reached by the old one, and has to get its answer.
const moveMs = 5000;

// Keeps this box at its relay, and moves it when another one is chosen. Gives what ends it.
export const relayOfBox = ({
  relays,
  store,
  arrival,
  ...options
}: RelayOfBoxOptions): (() => void) => {
  const open = (relay: string | undefined): RelayLine | undefined => {
    if (relay === undefined) return undefined;
    const hosting = arrival.at(relay, options.hosting);
    return new RelayLine({ ...options, hosting, relay: new URL(relay) });
  };
  let [at] = relays();
  let line = open(at);
  let move: NodeJS.Timeout | undefined;
  const look = (): void => {
    move = undefined;
    const [next] = relays();
    if (next === at) return;
    line?.close();
    at = next;
    line = open(next);
  };
  const unwatch = store.watch(({ kinds }) => {
    if (!kinds.has('setting')) return;
    move ??= setTimeout(look, moveMs);
    // It may be the one where this box still is.
    arrival.look();
  });
  return () => {
    unwatch();
    clearTimeout(move);
    line?.close();
  };
};
