import type { Frame } from '@flux/protocol';
import { channelMessage } from '@flux/protocol';

import type { Clock } from './clocks.ts';
import { network } from './network.ts';
import { PretendError } from './pretend-error.ts';

// The two ends of a line, as the app and the checks know it. `send` takes any message, so that a
// check can send what no app of today would.
export interface LineEvents {
  frame: (frame: Frame) => void;
  closed: () => void;
}
export interface OpenLine {
  send: (message: object) => void;
  close: () => void;
  // The box it has reached.
  box: () => string;
}

interface LineParts {
  clock: Clock;
  // Milliseconds a frame is on its way, as things are now.
  delay: () => number;
  events: LineEvents;
  // A frame from the app.
  heard: (frame: Frame) => void;
  gone: () => void;
}

// How long a side puts up with hearing nothing (2-messages-versions, 2.3).
const patience = 75_000;

const isFrame = (message: { type: string }): message is Frame =>
  ['hello', 'req', 'res', 'live'].includes(message.type);

// Everything crosses as text and is read as a real box would read it, so neither side can hand the
// other an object that is not a message.
const read = (text: string): Frame | undefined => {
  const reading = channelMessage(text);
  return reading.ok && isFrame(reading.value) ? reading.value : undefined;
};

// What is on its way in one direction, and when the last of it arrives.
interface Way {
  due: number;
  under: (() => void)[];
}

export class PretendLine implements OpenLine {
  readonly #parts: LineParts;
  readonly #toApp: Way = { due: 0, under: [] };
  readonly #toBox: Way = { due: 0, under: [] };
  #isOpen = true;
  #isSilent = false;

  constructor(parts: LineParts) {
    this.#parts = parts;
  }

  // From the app. What cannot be read, or is of a type nobody knows, is dropped.
  readonly send = (message: object): void => {
    const frame = read(JSON.stringify(message));
    if (frame === undefined) return;
    this.#later(this.#toBox, () => {
      this.#parts.heard(frame);
    });
  };

  readonly box = (): string => network.harbour;

  readonly close = (): void => {
    if (!this.#isOpen) return;
    this.#isOpen = false;
    this.#parts.gone();
  };

  // To the app.
  tell(message: Frame): void {
    const frame = read(JSON.stringify(message));
    if (frame === undefined) throw new PretendError(`a ${message.type} frame made no sense`);
    this.#later(this.#toApp, () => {
      this.#parts.events.frame(frame);
    });
  }

  // The line breaks. What was on its way is lost.
  cut(): void {
    if (!this.#isOpen) return;
    this.close();
    this.#parts.clock.after(0, this.#parts.events.closed);
  }

  // Nothing arrives any more, and nobody is told until both sides give up.
  silence(): void {
    if (this.#isSilent) return;
    this.#isSilent = true;
    this.#parts.clock.after(patience, () => {
      this.cut();
    });
  }

  // In the order they were sent, also when the line has become faster since.
  #later(way: Way, arrive: () => void): void {
    if (!this.#isOpen) return;
    const { clock, delay } = this.#parts;
    way.due = Math.max(way.due, clock.now() + delay());
    way.under.push(arrive);
    clock.after(Math.max(0, way.due - clock.now()), () => {
      const first = way.under.shift();
      if (this.#isOpen && !this.#isSilent) first?.();
    });
  }
}
