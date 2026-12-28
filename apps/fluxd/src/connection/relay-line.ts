import type { RelaySocketOptions, WhyOver } from './relay-socket.ts';
import { RelaySocket } from './relay-socket.ts';

export interface RelayLineOptions extends Omit<RelaySocketOptions, 'over'> {
  // Says a sentence to the operator.
  warn: (sentence: string) => void;
}

const firstWait = 1000;
const longestWait = 30_000;
// A relay that takes us and ends it at once is no better than one that is away.
const goodSeconds = 60;

const sentences: Record<WhyOver, string> = {
  unreachable: 'the relay cannot be reached. fluxd goes on without it and keeps trying.',
  lost: 'the connection to the relay is lost. fluxd goes on without it and keeps trying.',
  refused: 'the relay does not let this box in. fluxd goes on without it and keeps trying.',
  bad_version: 'the relay is of another version than this fluxd. One of the two has to be updated.',
  replaced:
    'another fluxd with the key of this box has taken its place at the relay. Only one of the two may run.',
};

// Trying again soon would not help, and with `replaced` the two would throw each other out for ever.
const isSlow: ReadonlySet<WhyOver> = new Set(['bad_version', 'replaced']);

// Between a half and the whole, so that all boxes do not come back at one moment.
const spread = (wait: number): number => {
  const [random = 0] = crypto.getRandomValues(new Uint32Array(1));
  return wait * (0.5 + random / 2 ** 33);
};

// Keeps this box's room at the relay open: one connection at a time, and after it the next.
export class RelayLine {
  readonly #options: RelayLineOptions;
  #socket: RelaySocket | undefined;
  #again: NodeJS.Timeout | undefined;
  #fails = 0;
  // What the operator was told last. Once is enough.
  #said: WhyOver | undefined;

  constructor(options: RelayLineOptions) {
    this.#options = options;
    this.#connect();
  }

  close(): void {
    clearTimeout(this.#again);
    this.#socket?.close();
  }

  #connect(): void {
    this.#socket = new RelaySocket({
      ...this.#options,
      over: (why, seconds) => {
        this.#over(why, seconds);
      },
    });
  }

  #over(why: WhyOver, seconds: number): void {
    if (seconds >= goodSeconds) {
      this.#fails = 0;
      this.#said = undefined;
    }
    if (this.#said !== why) this.#options.warn(sentences[why]);
    this.#said = why;
    const wait = isSlow.has(why) ? longestWait : firstWait * 2 ** this.#fails;
    this.#fails += 1;
    this.#again = setTimeout(
      () => {
        this.#connect();
      },
      spread(Math.min(wait, longestWait)),
    );
  }
}
