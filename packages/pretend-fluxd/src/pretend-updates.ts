import type { BoxUpdate, CommandArgs, CommandResult } from '@flux/protocol';

import type { Clock } from './clocks.ts';
import { network } from './network.ts';
import type { Draft } from './pretend-log.ts';
import type { PretendSessions } from './pretend-sessions.ts';

interface Parts {
  sessions: PretendSessions;
  clock: Clock;
  write: (drafts: readonly Draft[]) => void;
}

interface Asked {
  state: 'started' | 'done' | 'refused';
  code?: string;
  answer?: unknown;
  drafts?: Draft[];
  after?: () => void;
}

// The only one that is newer than what all of the boxes run at first.
const newest = '3.0.1';

const second = 1000;
const longestWait = 600 * second;

// How a box finds a newer version and goes on to it (2-messages-versions, 3.4). It fetches nothing. As the
// page is all there is, a box does not go away for its restart, and turns begin while it waits.
export class PretendUpdates {
  readonly #parts: Parts;
  readonly #updated = new Set<string>();
  // When each looked last.
  readonly #checked = new Map<string, number>();
  // Those under way, and whether somebody has said not to wait.
  readonly #going = new Map<string, { isNow: boolean }>();

  constructor({ sessions, clock, write }: Parts) {
    this.#parts = { sessions, clock, write };
  }

  ask(id: string, box: string, { look, now }: CommandArgs['box.update']): Asked {
    if (!network.isBox(box)) return { state: 'refused', code: 'not_possible' };
    const going = this.#going.get(box);
    if (going !== undefined) {
      if (now !== true) return { state: 'refused', code: 'under_way' };
      going.isNow = true;
      return { state: 'done', answer: { version: newest } };
    }
    this.#going.set(box, { isNow: now === true });
    return {
      state: 'started',
      drafts: [this.#said(box, { state: 'looking' })],
      after: () => {
        this.#later(1, () => {
          this.#looked(id, box, look === true);
        });
      },
    };
  }

  #looked(id: string, box: string, isLook: boolean): void {
    const checked = { checkedAt: this.#parts.clock.now() };
    if (this.#updated.has(box)) this.#end(id, box, null, { state: 'newest', ...checked });
    else if (isLook) {
      this.#end(id, box, newest, { state: 'found', version: newest, ...checked });
    } else {
      this.#say(box, { state: 'loading', version: newest, ...checked });
      this.#later(2, () => {
        this.#wait(id, box, this.#parts.clock.now() + longestWait);
      });
    }
  }

  #wait(id: string, box: string, until: number): void {
    const { sessions, clock } = this.#parts;
    const running = sessions
      .rows()
      .filter(({ owner, state }) => owner === box && state?.doing === 'turn')
      .map(({ session }) => session);
    const isOver = this.#going.get(box)?.isNow === true || clock.now() >= until;
    if (running.length > 0 && !isOver) {
      this.#say(box, { state: 'waiting', version: newest, sessions: running, until });
      this.#later(1, () => {
        this.#wait(id, box, until);
      });
      return;
    }
    this.#say(box, { state: 'restarting', version: newest });
    this.#later(2, () => {
      this.#updated.add(box);
      const info = network
        .values(clock.now())
        .flatMap((one): Draft[] =>
          one.kind === 'box.info' && one.box === box
            ? [{ kind: 'box.info', box, body: { ...one.body, version: newest } }]
            : [],
        );
      this.#parts.write(info);
      this.#end(id, box, newest, { state: 'updated', version: newest });
    });
  }

  #end(id: string, box: string, version: string | null, update: BoxUpdate): void {
    this.#going.delete(box);
    const body: CommandResult = { id, state: 'done', code: null, answer: { version } };
    this.#parts.write([this.#said(box, update), { kind: 'command.result', box, body }]);
  }

  #say(box: string, update: BoxUpdate): void {
    this.#parts.write([this.#said(box, update)]);
  }

  #said(box: string, update: BoxUpdate): Draft {
    const checkedAt = update.checkedAt ?? this.#checked.get(box);
    if (checkedAt !== undefined) this.#checked.set(box, checkedAt);
    return { kind: 'box.update', box, body: { checkedAt, ...update } };
  }

  #later(seconds: number, run: () => void): void {
    this.#parts.clock.after(seconds * second, run);
  }
}
