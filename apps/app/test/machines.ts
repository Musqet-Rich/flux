// A removed box, the machines it made up, and an honest box that knows of the removal. The app has
// not heard of it, and knows the first and the honest one. Not a test itself. For fake timers.
import type { BoxEnd } from './box-end.ts';
import type { World } from './line-world.ts';
import { keepAll, world } from './line-world.ts';
import type { ScriptedBox } from './scripted-box.ts';
import { add, remove } from './scripted-box.ts';
import { slowBoxes } from './slow-boxes.ts';

const { carried, lineOf, seconds } = slowBoxes;

export interface Machines extends World {
  gone: ScriptedBox;
  honest: ScriptedBox;
  // The removed one and then its machines. Each names the next one.
  chain: ScriptedBox[];
  // The list of one of them.
  lists: (box: ScriptedBox) => string[];
  // Second by second until it is so. Gives how many it took. Each box says that it is there.
  until: (isSo: () => boolean, most?: number) => Promise<number>;
  // The same, and whenever a line has ended there is a new one, with work on it.
  lines: (isSo: () => boolean, most?: number) => Promise<{ lines: number; took: number }>;
  // A box does this so many seconds after a call.
  after: (box: ScriptedBox, count: number, what: (end: BoxEnd) => unknown) => void;
}

// Its seconds, and what the boxes do in them.
const clock = (): Pick<Machines, 'until' | 'after'> => {
  const due: { end: BoxEnd; in: number; what: (end: BoxEnd) => unknown }[] = [];
  const second = async (): Promise<void> => {
    await seconds(1);
    for (const one of due) one.in -= 1;
    const open = due.filter(({ end }) => !end.isOver);
    await Promise.all(
      open.map((one) => (one.in === 0 ? one.what(one.end) : one.end.say({ type: 'wait' }))),
    );
    await carried();
  };
  const until: Machines['until'] = async (isSo, most = 600) => {
    if (isSo() || most === 0) return 0;
    await second();
    return 1 + (await until(isSo, most - 1));
  };
  const after: Machines['after'] = (box, wait, what) => {
    box.welcome = (end) => {
      due.push({ end, in: wait, what });
      return Promise.resolve();
    };
  };
  return { until, after };
};

export const machines = async (count: number): Promise<Machines> => {
  const made = await world(3 + count, false);
  const [gone, honest, other, ...more] = made.boxes as [
    ScriptedBox,
    ScriptedBox,
    ScriptedBox,
    ...ScriptedBox[],
  ];
  const base = [
    add(gone, 'full', gone),
    add(honest, 'full', gone),
    add(other, 'full', gone),
    add(made.app, 'app', gone),
  ];
  await made.home.take(base, gone.id);
  // Without its word nobody would know the honest one but by the removed one. It sleeps.
  await made.home.take(base, other.id);
  other.isAwake = false;
  // The machines are not kept, so in a dispute they get no work.
  keepAll(made.home, [honest, other]);
  honest.records = [...base, remove(gone)];
  const chain = [gone, ...more];
  const lists: Machines['lists'] = (box) => {
    const at = chain.indexOf(box);
    return [...base, ...chain.slice(Math.max(at, 1), at + 2).map((one) => add(one, 'full', gone))];
  };
  for (const box of chain) box.records = lists(box);

  const { until, after } = clock();
  const lines: Machines['lines'] = async (isSo, most) => {
    let last = lineOf(made);
    let opened = 1;
    const took = await until(() => {
      if (isSo()) return true;
      if (last.ends.all.length > 0) {
        last = lineOf(made);
        opened += 1;
      }
      return false;
    }, most);
    last.line.close();
    return { lines: opened, took };
  };
  return { ...made, gone, honest, chain, lists, until, lines, after };
};
