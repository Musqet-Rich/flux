const minute = 60_000;
const half = 30 * minute;
const longTurn = 120 * minute;
// Longer than that between two beats is a sleep, or a clock that was set.
const mostBetween = minute;
// After a start or a sleep managers are only being woken, a minute long, and nothing is judged yet.
const settling = 5 * minute;

// How a manager stands: the oldest thing that would wake it, and the turn that runs.
export interface Waiting {
  readonly cause: string | undefined;
  readonly turn: string | undefined;
}

interface Kept extends Waiting {
  // Without the time in turns, and with it.
  readonly waited: number;
  readonly inAll: number;
  readonly inTurn: number;
  // When it was first found stuck.
  readonly since: number | undefined;
}

const isStuck = ({ cause, turn, waited, inAll, inTurn }: Omit<Kept, 'since'>): boolean => {
  if (cause === undefined) return false;
  return turn === undefined ? waited >= half : inTurn >= longTurn && inAll >= half;
};

// How long each manager leaves waiting what would wake it (6-director, 3.5). Only the time counts in which
// this box was awake and fluxd ran, as nobody could have been woken in any other. It is kept in memory,
// so a restart begins the 30 minutes anew.
export class Patience {
  readonly #kept = new Map<string, Kept>();
  #last: number | undefined;
  #up = 0;

  // After a start or a sleep.
  started(): void {
    this.#last = undefined;
    this.#up = 0;
  }

  // To be called all the time. Gives those that are stuck since this one.
  beat(all: ReadonlyMap<string, Waiting>, now: number): string[] {
    const passed = Math.min(Math.max(now - (this.#last ?? now), 0), mostBetween);
    this.#last = now;
    this.#up += passed;
    for (const manager of this.#kept.keys()) if (!all.has(manager)) this.#kept.delete(manager);
    return [...all]
      .filter(([manager, one]) => this.#add(manager, one, { passed, now }))
      .map(([manager]) => manager);
  }

  // It has the whole time again, from now on.
  again(manager: string): void {
    this.#kept.delete(manager);
  }

  // Since when a manager is stuck. Nothing if it is not, nor if it stands otherwise by now than at the
  // last beat. That is only asked if it matters.
  stuckSince(manager: string, now: () => Waiting): number | undefined {
    const kept = this.#kept.get(manager);
    if (kept?.since === undefined) return undefined;
    const { cause, turn } = now();
    return kept.cause === cause && kept.turn === turn ? kept.since : undefined;
  }

  // Whether it is stuck since now.
  #add(manager: string, one: Waiting, { passed, now }: { passed: number; now: number }): boolean {
    const before = this.#kept.get(manager);
    // The oldest was given, or is not there any more: what comes after it has the whole time again. So has
    // one that was stuck and then began or ended a turn, or what was told of it would be told again at once.
    const isOver = before?.since !== undefined && before.turn !== one.turn;
    const same = before?.cause === one.cause && !isOver ? before : undefined;
    const time = {
      waited: (same?.waited ?? 0) + (same && one.turn === undefined ? passed : 0),
      inAll: (same?.inAll ?? 0) + (same ? passed : 0),
      inTurn: before && before.turn === one.turn ? before.inTurn + passed : 0,
    };
    // One that was stuck before a sleep still is.
    const mayJudge = this.#up >= settling || same?.since !== undefined;
    const is = mayJudge && isStuck({ ...one, ...time });
    this.#kept.set(manager, { ...one, ...time, since: is ? (same?.since ?? now) : undefined });
    return is && same?.since === undefined;
  }
}
