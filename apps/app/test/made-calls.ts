// What a removed box and its machines do with a call, and a relay that takes so many a minute. Not a
// test itself. For fake timers.
import { vi } from 'vitest';

import type { BoxEnd } from './box-end.ts';
import type { World } from './line-world.ts';
import type { Machines } from './machines.ts';
import { remove } from './scripted-box.ts';
import type { ScriptedBox } from './scripted-box.ts';

type Does = (end: BoxEnd, box: ScriptedBox, made: Machines) => unknown;

const hangsUp: Does = (end) => {
  end.end();
};
const leaves: Does = (end) => {
  end.leave();
};
const isOut: Does = (end, box, { lists }) =>
  end.say({ type: 'members', records: [...lists(box), remove(box)], more: false });
const listAndEnd = async (end: BoxEnd): Promise<void> => {
  await end.list();
  end.end();
};
const part = (records: string[]) => ({ type: 'members', records, more: true });

const ways: Does[] = [hangsUp, leaves, isOut, listAndEnd, (end) => end.list(), () => {}];

// Something else at each call, made up from a seed.
const any =
  (made: Machines, chance: () => number, box: ScriptedBox) =>
  async (end: BoxEnd): Promise<void> => {
    const how = ways[Math.floor(chance() * ways.length)] ?? listAndEnd;
    made.after(box, Math.ceil(chance() * 19), (one) => how(one, box, made));
    const { welcome } = box;
    box.welcome = any(made, chance, box);
    if (chance() < 0.7) await end.say(part(made.lists(box)));
    await welcome(end);
  };

const takesAMinute = ({ relay }: World, most: number): void => {
  const calls = new Map<number, number>();
  vi.spyOn(relay, 'lets').mockImplementation(() => {
    const minute = Math.floor(Number(vi.getMockedSystemTime()) / 60_000);
    const count = (calls.get(minute) ?? 0) + 1;
    calls.set(minute, count);
    return count <= most;
  });
};

export const madeCalls: {
  hangsUp: Does;
  leaves: Does;
  isOut: Does;
  listAndEnd: typeof listAndEnd;
  any: typeof any;
  takesAMinute: typeof takesAMinute;
} = { hangsUp, leaves, isOut, listAndEnd, any, takesAMinute };
