import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { BoxEnd } from '../../test/box-end.ts';
import { world } from '../../test/line-world.ts';
import type { ScriptedBox } from '../../test/scripted-box.ts';
import { add, remove } from '../../test/scripted-box.ts';
import { slowBoxes } from '../../test/slow-boxes.ts';

const { carried, gotWork, lineOf, part, seconds } = slowBoxes;

// What a removed box can do to keep the others from being heard, but for one list that never ends
// (`late.test.ts`). It may delay them, and not for good (2-messages-versions, 3.1).

beforeEach(() => {
  vi.useFakeTimers({
    now: 1_800_000_000_000,
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// The calls that go on, of those that have said hello: before that nothing can be said on them.
const open = ({ calls }: ScriptedBox): BoxEnd[] =>
  calls.all.filter(({ isOver, got }) => !isOver && got.all.length > 0);

// Each second, until it is so. Gives back how many it took.
const until = async (isSo: () => boolean, each: () => Promise<void>, took = 0): Promise<number> => {
  if (isSo() || took > 600) return took;
  await seconds(1);
  await each();
  await carried();
  return until(isSo, each, took + 1);
};

test('machines that each name the next one hold a line for three turns', async () => {
  const made = await world(8, false);
  const [gone, honest, ...machines] = made.boxes as [ScriptedBox, ScriptedBox, ...ScriptedBox[]];
  const base = [add(gone, 'full', gone), add(honest, 'full', gone)];
  await made.home.take(base, gone.id);
  honest.records = [...base, remove(gone)];
  honest.isAwake = false;
  const chain = [gone, ...machines];
  for (const [at, box] of chain.entries()) {
    const names = [box, ...machines.slice(at, at + 1)].map((each) => add(each, 'full', gone));
    box.welcome = (end) => end.say({ ...part, records: [...base, ...names] });
  }
  const goOn = async (): Promise<void> => {
    await Promise.all(chain.flatMap((box) => open(box)).map((end) => end.say({ type: 'wait' })));
  };
  const { ends } = lineOf(made);
  expect(await until(() => ends.all.length > 0, goOn)).toBe(60);
  expect(chain.filter(({ calls }) => calls.all.length > 0)).toHaveLength(3);
  // The others are asked for five seconds, and each has twice the time.
  const again = lineOf(made).ends;
  expect(await until(() => again.all.length > 0, goOn)).toBe(125);

  honest.isAwake = true;
  const { line } = lineOf(made);
  await until(() => gotWork(honest), goOn);
  expect(chain.some((box) => gotWork(box))).toBe(false);
  line.close();
});

test('one that ends each line at once does not keep slow ones from their turn', async () => {
  const made = await world(3);
  const [last, one, two] = made.boxes as [ScriptedBox, ScriptedBox, ScriptedBox];
  last.welcome = async (end) => {
    await end.list();
    end.end();
  };
  // Each call that they take, and for how many seconds it has waited for the list.
  const waits = new Map<BoxEnd, number>();
  for (const box of [one, two]) {
    box.records.push(remove(last));
    box.welcome = (end) => {
      waits.set(end, 0);
      return Promise.resolve();
    };
  }
  const slowly = async (): Promise<void> => {
    for (const [end, waited] of waits) waits.set(end, waited + 1);
    await Promise.all([...waits].filter(([, waited]) => waited === 8).map(([end]) => end.list()));
  };
  await lineOf(made).ends.count(1);
  const { line } = lineOf(made);
  const took = await until(() => gotWork(one), slowly);
  // Five for the others, eight for its own list and five more.
  expect(took).toBeLessThan(20);
  expect(gotWork(last)).toBe(false);
  line.close();
});

test('one that named others, and then ends each call without a word, does not hide them', async () => {
  const made = await world(3);
  const [last, one, two] = made.boxes as [ScriptedBox, ScriptedBox, ScriptedBox];
  for (const other of [one, two]) {
    other.isAwake = false;
    other.records.push(remove(last));
  }
  last.welcome = async (end) => {
    await end.say({ ...part, records: [remove(one), remove(two)] });
    end.end();
  };
  await lineOf(made).ends.count(1);
  last.welcome = (end) => {
    end.end();
    return Promise.resolve();
  };
  await lineOf(made).ends.count(1);
  for (const other of [one, two]) other.isAwake = true;
  const { called, ends } = lineOf(made);
  await last.calls.count(3);
  await seconds(5);
  await ends.count(1);
  expect(new Set(called().slice(0, 2))).toEqual(new Set([one.id, two.id]));
  expect(made.home.boxes()).toEqual([]);
});
