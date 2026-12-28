import type { Frame, TopicData } from '@flux/protocol';

import type { Clock } from './clocks.ts';
import { clocks } from './clocks.ts';
import { madeUpSessions } from './made-up-sessions.ts';
import { network } from './network.ts';
import { PretendCommands } from './pretend-commands.ts';
import type { LineEvents, OpenLine } from './pretend-line.ts';
import { PretendLine } from './pretend-line.ts';
import type { Draft } from './pretend-log.ts';
import { PretendLog } from './pretend-log.ts';
import { PretendQuestions } from './pretend-questions.ts';
import { PretendRunner } from './pretend-runner.ts';
import { PretendSessions } from './pretend-sessions.ts';

export interface PretendOptions {
  clock?: Clock | undefined;
  // Milliseconds a frame takes, and between two things a turn does.
  delay?: number | undefined;
  pace?: number | undefined;
  // Characters in one part of an answer.
  partSize?: number | undefined;
  rcFormat?: number | undefined;
}

export interface PretendFluxd {
  // The seam of the app: 2-messages-versions, 2.3. It offers no member actions.
  open: (events: LineEvents) => OpenLine;
  // Breaks every line there is. A new one can be opened at once.
  cut: () => void;
}

interface Connected {
  line: PretendLine;
  isGreeted: boolean;
  // The sessions this app has opened. What is being written in others is not sent to it.
  opened: Set<string>;
}

// A small fluxd inside the page, with made-up boxes and sessions, in memory only. It speaks the
// frames of the real one, and is for development, the demo and tests.
class Box {
  readonly #clock: Clock;
  readonly #options: PretendOptions;
  readonly #log: PretendLog;
  readonly #questions: PretendQuestions;
  readonly #apps = new Set<Connected>();

  constructor(options: PretendOptions) {
    const { clock = clocks.real, pace = 60 } = options;
    this.#options = options;
    this.#clock = clock;
    this.#log = new PretendLog(network.harbour, clock);
    this.#log.write([...network.values(clock.now()), ...madeUpSessions(clock.now())]);
    const log = this.#log;
    const sessions = new PretendSessions(log);
    const { write } = this;
    const runner = new PretendRunner({
      sessions,
      clock,
      pace,
      write,
      stream: (data) => {
        this.#show('stream', data);
      },
      tool: (data) => {
        this.#show('tool', data);
      },
    });
    const isAwake = (box: string): boolean =>
      network.boxes(clock.now()).some((one) => one.box === box && one.awake);
    const commands = new PretendCommands({ log, sessions, runner, clock, isAwake, write });
    this.#questions = new PretendQuestions({
      log,
      sessions,
      runner,
      commands,
      clock,
      partSize: options.partSize ?? 200_000,
      toAll: (entries) => {
        this.#toAll(entries);
      },
    });
  }

  readonly open = (events: LineEvents): OpenLine => {
    const line = new PretendLine({
      clock: this.#clock,
      delay: this.#options.delay ?? 0,
      events,
      heard: (frame) => {
        this.#heard(app, frame);
      },
      gone: () => {
        this.#apps.delete(app);
      },
    });
    const app: Connected = { line, isGreeted: false, opened: new Set() };
    this.#apps.add(app);
    const { rcFormat } = this.#options;
    line.tell({
      type: 'hello',
      version: '3.0.0',
      features: [],
      clock: this.#clock.now(),
      ...(rcFormat === undefined ? {} : { rcFormat }),
    });
    return line;
  };

  readonly cut = (): void => {
    for (const { line } of this.#apps) line.cut();
  };

  // First the log, then every app that is connected (1-log, 3.1).
  readonly write = (drafts: readonly Draft[]): void => {
    this.#toAll(this.#log.write(drafts));
  };

  #toAll(entries: string[]): void {
    for (const { line, isGreeted } of this.#apps) {
      if (isGreeted) line.tell({ type: 'live', topic: 'entries', data: { entries } });
    }
  }

  #show<K extends 'stream' | 'tool'>(topic: K, data: TopicData[K]): void {
    for (const { line, opened } of this.#apps) {
      if (opened.has(data.session)) line.tell({ type: 'live', topic, data });
    }
  }

  #heard(app: Connected, frame: Frame): void {
    if (frame.type === 'hello') app.isGreeted = true;
    if (frame.type === 'req' && app.isGreeted) this.#questions.ask(app, frame);
  }
}

export const pretendFluxd = (options: PretendOptions = {}): PretendFluxd => {
  const { open, cut } = new Box(options);
  return { open, cut };
};
