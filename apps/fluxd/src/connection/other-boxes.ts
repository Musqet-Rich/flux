import type { Members } from '../members/members.ts';
import { typeOf } from '../members/type-of.ts';
import type { Serve } from './member-line.ts';
import type { OtherBoxOptions } from './other-box.ts';
import { OtherBox } from './other-box.ts';

export interface OtherBoxesOptions extends Omit<OtherBoxOptions, 'box'> {
  members: Pick<Members, 'all' | 'standing' | 'watch'>;
}

export interface OtherBoxes {
  // For the front door: its lines, and those to the boxes that were called.
  serve: Serve;
  // This member says that this box was removed. Only a box that is called matters.
  saidRemoved: (by: string) => void;
  // This box is in its room at the relay.
  online: () => void;
  // Begins to call them. Gives what ends that.
  open: () => () => void;
}

// A computer that is only busy is not this late.
const sleptMs = 15_000;

// Once a second while it runs, and says whether this computer has slept since.
const secondsOf = (
  now: () => number,
  tick: (hasSlept: boolean) => void,
): { run: () => void; stop: () => void } => {
  let clock: NodeJS.Timeout | undefined;
  let last = 0;
  return {
    run: () => {
      if (clock !== undefined) return;
      last = now();
      clock = setInterval(() => {
        const before = last;
        last = now();
        tick(last - before > sleptMs);
      }, 1000);
    },
    stop: () => {
      clearInterval(clock);
      clock = undefined;
    },
  };
};

// The full boxes that this one calls: none if it is a limited one, or was removed.
const toCall = (
  members: OtherBoxesOptions['members'],
  self: string,
): Map<string, OtherBoxOptions['box']> => {
  const mayCall = typeOf(members, self) === 'full' && members.standing(self) !== 'removed';
  const full = members
    .all()
    .filter(({ type, standing }) => type === 'full' && standing === 'served');
  const callable = mayCall ? full.filter(({ id }) => id !== self) : [];
  return new Map(callable.map(({ id, key }) => [id, { id, key }]));
};

// The lines to all other full boxes. A box that is alone calls nobody, and has no clock for it.
export const otherBoxes = ({ members, ...options }: OtherBoxesOptions): OtherBoxes => {
  const { self, serve, others, now } = options;
  const boxes = new Map<string, OtherBox>();
  let isOpen = false;
  const seconds = secondsOf(now, (hasSlept) => {
    for (const box of boxes.values()) {
      if (hasSlept) box.woke();
      box.tick();
    }
  });
  const look = (): void => {
    if (!isOpen) return;
    const wanted = toCall(members, self);
    for (const [id, box] of boxes) {
      if (wanted.has(id)) continue;
      boxes.delete(id);
      if (members.standing(id) === 'served') box.close();
      else box.release();
      others.forget(id);
    }
    for (const [id, box] of wanted) {
      if (!boxes.has(id)) boxes.set(id, new OtherBox({ ...options, box }));
    }
    if (boxes.size === 0) seconds.stop();
    else seconds.run();
  };
  members.watch(look);
  return {
    serve: (line) => (boxes.get(line.id)?.serve ?? serve)(line),
    saidRemoved: (by) => {
      boxes.get(by)?.saidRemoved();
    },
    online: () => {
      for (const box of boxes.values()) box.online();
    },
    open: () => {
      isOpen = true;
      look();
      return () => {
        isOpen = false;
        seconds.stop();
        for (const box of boxes.values()) box.close();
        boxes.clear();
      };
    },
  };
};
