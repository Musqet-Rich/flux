import type { Frame, Topic, TopicData } from '@flux/protocol';
import { rcFormat } from '@flux/protocol';

import type { Clock } from './clocks.ts';
import { network } from './network.ts';
import type { LineEvents, OpenLine } from './pretend-line.ts';
import { PretendLine } from './pretend-line.ts';

export interface ConnectedApp {
  line: PretendLine;
  isGreeted: boolean;
  // The sessions this app has opened. The queue's order and what is being written in others is not
  // sent to it.
  opened: Set<string>;
}

interface AppsParts {
  clock: Clock;
  // Milliseconds a frame is on its way.
  delay: number;
  asked: (app: ConnectedApp, frame: Extract<Frame, { type: 'req' }>) => void;
}

// The apps that are connected, and how good their lines are.
export class PretendApps {
  readonly #parts: AppsParts;
  readonly #apps = new Set<ConnectedApp>();
  #delay: number;

  constructor(parts: AppsParts) {
    this.#parts = parts;
    this.#delay = parts.delay;
  }

  readonly open = (events: LineEvents): OpenLine => {
    const { clock } = this.#parts;
    const line = new PretendLine({
      clock,
      delay: () => this.#delay,
      events,
      heard: (frame) => {
        this.#heard(app, frame);
      },
      gone: () => {
        this.#apps.delete(app);
      },
    });
    const app: ConnectedApp = { line, isGreeted: false, opened: new Set() };
    this.#apps.add(app);
    const { features } = network;
    line.tell({ type: 'hello', version: '3.0.0', features, clock: clock.now(), rcFormat });
    return line;
  };

  readonly cut = (): void => {
    for (const { line } of this.#apps) line.cut();
  };

  readonly silence = (): void => {
    for (const { line } of this.#apps) line.silence();
  };

  readonly slow = (milliseconds: number): void => {
    this.#delay = milliseconds;
  };

  toAll<K extends Topic>(topic: K, data: TopicData[K]): void {
    for (const { line, isGreeted } of this.#apps) {
      if (isGreeted) line.tell({ type: 'live', topic, data });
    }
  }

  // How the queue of a session goes on and what is being written or done in it, to the apps that have opened it.
  toOpened<K extends 'queue' | 'stream' | 'tool'>(topic: K, data: TopicData[K]): void {
    for (const { line, opened } of this.#apps) {
      if (opened.has(data.session)) line.tell({ type: 'live', topic, data });
    }
  }

  // An app of another release candidate gets no answers (2-messages-versions, 3.5).
  #heard(app: ConnectedApp, frame: Frame): void {
    if (frame.type === 'hello') app.isGreeted = frame.rcFormat === rcFormat;
    if (frame.type === 'req' && app.isGreeted) this.#parts.asked(app, frame);
  }
}
