import type { Clock } from './clocks.ts';
import { clocks } from './clocks.ts';
import { madeUpSessions } from './made-up-sessions.ts';
import { network } from './network.ts';
import { PretendApps } from './pretend-apps.ts';
import { PretendCommands } from './pretend-commands.ts';
import type { Draft } from './pretend-log.ts';
import { PretendLog } from './pretend-log.ts';
import { PretendPresence } from './pretend-presence.ts';
import { PretendQuestions } from './pretend-questions.ts';
import { PretendRunner } from './pretend-runner.ts';
import { PretendSessions } from './pretend-sessions.ts';

export interface PretendOptions {
  clock?: Clock | undefined;
  // Milliseconds a frame takes at first, and between two things a turn does.
  delay?: number | undefined;
  pace?: number | undefined;
  // Bytes in one part of an answer.
  partSize?: number | undefined;
}

export interface PretendFluxd {
  // The seam of the app: 2-messages-versions, 2.3. It offers no member actions.
  open: PretendApps['open'];
  // Breaks every line there is. A new one can be opened at once.
  cut: () => void;
  // Nothing crosses the lines there are any more, and they close after 75 seconds of it.
  silence: () => void;
  // From now on a frame takes this many milliseconds.
  slow: (milliseconds: number) => void;
  // While it is behind, it holds less than any app has seen (1-log, 3.3).
  behind: (isBehind: boolean) => void;
  // Lets a box other than the one connected to fall asleep, and wakes it.
  sleep: (box: string) => void;
  wake: (box: string) => void;
}

// A small fluxd inside the page, with made-up boxes and sessions, in memory only. It speaks the
// frames of the real one, and is for development, the demo and tests.
class Box {
  readonly apps: PretendApps;
  readonly #log: PretendLog;
  readonly #presence: PretendPresence;
  readonly #runner: PretendRunner;
  readonly #commands: PretendCommands;
  #isBehind = false;
  readonly #sessions: PretendSessions;

  constructor({ clock = clocks.real, pace = 60, delay = 0, partSize = 200_000 }: PretendOptions) {
    const log = new PretendLog(network.harbour, clock);
    this.#log = log;
    log.write([...network.values(clock.now()), ...madeUpSessions(clock.now())]);
    const sessions = new PretendSessions(log);
    const presence = new PretendPresence(clock);
    this.#presence = presence;
    this.#sessions = sessions;
    const { write } = this;
    const runner = new PretendRunner({
      sessions,
      clock,
      pace,
      write,
      stream: (data) => {
        this.apps.toOpened('stream', data);
      },
      tool: (data) => {
        this.apps.toOpened('tool', data);
      },
    });
    this.#runner = runner;
    const commands = new PretendCommands({ log, sessions, runner, clock, presence, write });
    this.#commands = commands;
    const questions = new PretendQuestions({
      log,
      sessions,
      runner,
      commands,
      clock,
      presence,
      partSize,
      isBehind: () => this.#isBehind,
      toAll: (entries, session) => {
        this.#toAll(entries, session === undefined ? [] : [session]);
      },
    });
    this.apps = new PretendApps({
      clock,
      delay,
      asked: (app, frame) => {
        questions.ask(app, frame);
      },
    });
    for (const { session } of sessions.rows()) runner.next(session);
  }

  // First the log, then every app that is connected (1-log, 3.1). A queue whose order or set has
  // changed goes after the entries that changed it, to those that have the session open.
  readonly write = (drafts: readonly Draft[]): void => {
    const about = drafts.flatMap(({ session }) => (session === undefined ? [] : [session]));
    const sessions = [...new Set(about)];
    const before = new Map(sessions.map((session) => [session, this.#queueOf(session).join(' ')]));
    this.#toAll(this.#log.write(drafts), sessions);
    for (const session of sessions) {
      const queued = this.#queueOf(session);
      if (queued.join(' ') !== before.get(session)) {
        this.apps.toOpened('queue', { session, ids: queued });
      }
    }
  };

  #queueOf(session: string): string[] {
    const left = [...this.#sessions.waiting(session), ...this.#sessions.toKnow(session)];
    return left.map(({ body }) => body.id);
  }

  // The entries, and the new row of each session they are about.
  #toAll(entries: string[], about: readonly string[]): void {
    const rows = about.flatMap((session) => this.#sessions.row(session));
    this.apps.toAll('entries', { entries: this.#sessions.live(entries) });
    for (const row of rows) this.apps.toAll('session', row);
  }

  readonly behind = (isBehind: boolean): void => {
    this.#isBehind = isBehind;
  };

  readonly sleep = (box: string): void => {
    this.#turn(box, false, () => {
      this.#runner.sleep(box);
    });
  };

  // It goes on where it was, and does the commands that waited for it.
  readonly wake = (box: string): void => {
    this.#turn(box, true, () => {
      this.#runner.wake(box);
      this.#commands.wake();
    });
  };

  #turn(box: string, awake: boolean, then: () => void): void {
    const presence = this.#presence.set(box, awake);
    if (presence === undefined) return;
    this.apps.toAll('boxes', presence);
    then();
  }
}

export const pretendFluxd = (options: PretendOptions = {}): PretendFluxd => {
  const { apps, behind, sleep, wake } = new Box(options);
  const { open, cut, silence, slow } = apps;
  return { open, cut, silence, slow, behind, sleep, wake };
};
