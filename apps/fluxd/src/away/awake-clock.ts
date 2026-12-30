import type { SettingValues } from '@flux/protocol';

import type { Away } from '../session/session-log.ts';
import { type LastAwake, lastAwake } from './last-awake.ts';
import { mustAsk } from './must-ask.ts';
import { processorTime } from './processor-time.ts';

interface Parts {
  readonly note: LastAwake;
  readonly now: () => number;
  // How long the processors of this computer have been there for, busy or idle: `processorTime`.
  readonly processors: () => number | undefined;
}

const second = 1000;
const minute = 60 * second;
// Between two calls of `beat`, as `box-sessions.ts` has it.
const between = 5 * second;
const late = 30 * second;
// A computer that is only busy is never this late.
const longestBusy = 10 * minute;

// Knows how long this box was away, by the wall clock (4-session-life, 3.2 and 3.7).
class Clock {
  readonly #parts: Parts;
  // When it was last awake, as far as it is noted.
  #last: number | undefined;
  #hasMark: boolean;
  // When the last call of `beat` was, and what the processors had counted then.
  #beat: number | undefined;
  #processors: number | undefined;

  constructor(parts: Parts) {
    this.#parts = parts;
    this.#last = parts.note.read();
    this.#hasMark = parts.note.isUpdate();
  }

  // Whether to ask before anything goes on, after a start or a wake.
  asks(setting: SettingValues['away'] | null): Away | undefined {
    const last = this.#last;
    const now = this.#parts.now();
    const isAsking = mustAsk({ setting, last, now, isUpdate: this.#hasMark });
    return isAsking ? { since: last ?? null } : undefined;
  }

  // To be called every five seconds, and before anything is started by itself. Gives back whether the
  // computer slept since the last call.
  //
  // A computer that is only busy can be late too. While it is awake its processors count on, busy or
  // idle, so a delay that they counted was no sleep. That is not tried on a sleeping computer, so
  // it only decides about short delays: a long one always is a sleep. If a busy one is taken for a
  // sleep after all, or the clock was put forward, its sessions are looked at once more and nothing
  // is cut. Only with "Always ask", or if the clock says more than 24 hours, the person is asked
  // without need, and then the turns that run are cut for it.
  beat(): boolean {
    const now = this.#parts.now();
    const passed = now - (this.#beat ?? now);
    // Also asked before every message, and each reading of the processors costs a little.
    if (this.#beat !== undefined && passed >= 0 && passed < second) return false;
    const processors = this.#parts.processors();
    const counted = (processors ?? 0) - (this.#processors ?? 0);
    this.#beat = now;
    this.#processors = processors;
    if (passed <= between + late) return false;
    return passed > longestBusy || counted < passed / 2;
  }

  // The rule was applied, and all that came of it is written. Notes the time, once a minute.
  up(): void {
    const { note, now } = this.#parts;
    const time = now();
    // Also if the clock was put back.
    if (this.#last !== undefined && Math.abs(time - this.#last) < minute && !this.#hasMark) return;
    try {
      // First, or beside a new note it would count for a crash as well.
      if (this.#hasMark) note.removeMark();
      this.#hasMark = false;
      note.write(time);
    } catch {
      // Such as with a full disk, of which the log says enough. It is tried again in a
      // minute. Until then a start finds an old note, and at worst asks without need.
      if (this.#hasMark) return;
    }
    // For a wake it counts all the same.
    this.#last = time;
  }
}

export type AwakeClock = Pick<Clock, 'asks' | 'beat' | 'up'>;

// Of the box with this data folder.
export const awakeClock = (
  folder: string,
  now: () => number = Date.now,
  processors = processorTime,
): AwakeClock => new Clock({ note: lastAwake(folder), now, processors });
