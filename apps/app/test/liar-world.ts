// A box that was removed and has a machine of its own, two others that know, and an app that does
// not. What the first two say is made up from a seed. Not a test itself.
import { vi } from 'vitest';

import type { Line } from '../src/connection/seam.ts';
import type { BoxEnd } from './box-end.ts';
import { Inbox } from './inbox.ts';
import type { World } from './line-world.ts';
import { ask, keepAll, listen, world } from './line-world.ts';
import type { ScriptedBox } from './scripted-box.ts';
import { add, person, remove } from './scripted-box.ts';

type Four = [ScriptedBox, ScriptedBox, ScriptedBox, ScriptedBox];

export interface LiarWorld extends World {
  gone: ScriptedBox;
  own: ScriptedBox;
  honest: [ScriptedBox, ScriptedBox];
  // Opens a line, gives work, and waits until the line has ended or the work has arrived.
  work: () => Promise<void>;
  // The boxes that got work, in order.
  worked: ScriptedBox[];
  // What the app ever told any box.
  told: () => string[];
}

const callsTo = (boxes: readonly ScriptedBox[]): BoxEnd[] =>
  boxes.flatMap(({ calls }) => calls.all);

// Whether those that know were called since, and all is said: only the box in reach stays.
const heardAfterNow = (honest: readonly ScriptedBox[], line: Line): (() => boolean) => {
  const before = callsTo(honest).length;
  return () => {
    const others = honest.filter(({ id }) => id !== line.box?.());
    return callsTo(honest).length > before && callsTo(others).every(({ isOver }) => isOver);
  };
};

export const liarWorld = async (): Promise<LiarWorld> => {
  const made = await world(4, false);
  const [gone, one, two, own] = made.boxes as Four;
  const list = [gone, one, two].map((box) => add(box, 'full', gone));
  list.push(add(made.app, 'app', gone));
  for (const box of [gone, one, two]) box.records = [...list];
  await made.home.take(list, gone.id);
  keepAll(made.home, [one, two]);
  for (const box of [one, two]) box.records.push(remove(gone));
  const honest: [ScriptedBox, ScriptedBox] = [one, two];
  const works = new Inbox<ScriptedBox>();
  for (const box of made.boxes) {
    box.heard = ({ type }) => {
      if (type === 'req') works.put(box);
    };
  }
  return {
    ...made,
    gone,
    own,
    honest,
    work: async () => {
      const heard = listen();
      const line = made.seam.open(heard);
      line.send(ask('work', 'command.send'));
      const before = works.all.length;
      // A line that was cut is waited for until five seconds are over. For the test they are, once
      // those that know have been heard, so that they are never too late.
      const isHeard = heardAfterNow(honest, line);
      await vi.waitUntil(
        () => {
          if (honest.every(({ isAwake }) => !isAwake) || isHeard()) vi.advanceTimersByTime(100);
          return heard.ends.all.length > 0 || works.all.length > before;
        },
        { interval: 5, timeout: 20_000 },
      );
      line.close();
    },
    worked: works.all,
    told: () =>
      made.boxes
        .flatMap(({ calls }) => calls.all.flatMap((end) => end.got.all))
        .flatMap((said) => (said.type === 'members' ? said.records : [])),
  };
};

// The same numbers for the same seed (a linear congruential generator).
export const numbers = (seed: number): (() => number) => {
  let last = seed;
  return () => {
    last = (last * 1_103_515_245 + 12_345) % 2_147_483_648;
    return last / 2_147_483_648;
  };
};

// Any lies, in any of the ways a box can tell them.
export const lie = async (
  { gone, own, honest: [one, two] }: LiarWorld,
  chance: () => number,
): Promise<void> => {
  const nobody = await person();
  const throughs = [gone, one, own, nobody];
  const added = add(own, 'full', throughs[Math.floor(chance() * throughs.length)] ?? gone);
  const lies = [added, remove(one), remove(two), add(nobody, 'full', own), remove(gone)];
  const base = [...gone.records];
  for (const box of [gone, own]) {
    box.records = [...base, ...lies.filter((_, at) => chance() < (at < 3 ? 0.8 : 0.2))];
    const [drops, isLate] = [chance() < 0.3, chance() < 0.3];
    box.welcome = async (end) => {
      if (isLate) await end.say({ type: 'members', records: base, more: true });
      await end.list({ more: drops });
      if (drops) end.end();
    };
  }
};

// The first line, at which those who know may sleep. Then nobody can tell who was removed, so what is
// given is no fault and is forgotten.
export const firstLine = async (
  { honest, work, worked }: LiarWorld,
  isAsleep: boolean,
): Promise<void> => {
  for (const box of honest) box.isAwake = !isAsleep;
  await work();
  if (isAsleep) worked.length = 0;
  for (const box of honest) box.isAwake = true;
};
