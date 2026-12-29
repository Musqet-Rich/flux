import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { numbers } from '../../test/liar-world.ts';
import { madeCalls } from '../../test/made-calls.ts';
import type { Machines } from '../../test/machines.ts';
import { machines } from '../../test/machines.ts';
import { add, person } from '../../test/scripted-box.ts';
import type { ScriptedBox } from '../../test/scripted-box.ts';
import { slowBoxes } from '../../test/slow-boxes.ts';
import { Home } from './home.ts';
import { relaySeam } from './relay-seam.ts';

const { gotWork, lineOf, part } = slowBoxes;
const { hangsUp, leaves, isOut, listAndEnd, any, takesAMinute } = madeCalls;

// A call that was taken and ended before work could go was that box's turn, whatever ended it. It is
// called again after all that are known by then (`turns.ts`). So a removed box and the machines it
// makes up can delay the others, and not for good (2-messages-versions, 3.1).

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

const called = (boxes: readonly ScriptedBox[]): number =>
  boxes.reduce((sum, { calls }) => sum + calls.all.length, 0);
const worked = (boxes: readonly ScriptedBox[]): boolean => boxes.some((box) => gotWork(box));

test.each([
  ['hangs up after 10 seconds', 10, hangsUp],
  ['hangs up after 14 seconds', 14, hangsUp],
  ['leaves the relay after 19 seconds', 19, leaves],
  ['says after 19 seconds that it was removed itself', 19, isOut],
])('a line ends after three machines of which each %s', async (_, wait, how) => {
  const made = await machines(8);
  const { honest, chain, lists, after, until, lines } = made;
  for (const box of chain) {
    after(box, wait, (end) => how(end, box, made));
    const { welcome } = box;
    box.welcome = async (end) => {
      await welcome(end);
      await end.say({ ...part, records: lists(box) });
    };
  }
  honest.isAwake = false;
  const { ends } = lineOf(made);
  expect(await until(() => ends.all.length > 0)).toBeLessThanOrEqual(3 * wait + 3);
  expect(chain.filter(({ calls }) => calls.all.length > 0).length).toBeLessThanOrEqual(3);
  honest.isAwake = true;
  expect((await lines(() => gotWork(honest))).lines).toBeLessThanOrEqual(2);
  expect(worked(chain)).toBe(false);
});

test('machines that are known and never say a word have one turn each', async () => {
  const made = await machines(8);
  const { gone, honest, chain, home, after, lines } = made;
  await home.take(
    chain.flatMap(({ records }) => records),
    gone.id,
  );
  for (const box of chain) after(box, 10, (end) => hangsUp(end, box, made));
  honest.isAwake = false;
  const { ends } = lineOf(made);
  await made.until(() => ends.all.length > 0);
  expect(called(chain)).toBe(3);
  honest.isAwake = true;
  await lines(() => gotWork(honest));
  expect(called(chain)).toBeLessThanOrEqual(3 + chain.length);
  expect(worked(chain)).toBe(false);
});

// The box is up and its line drops before the removed one has answered.
const droppedOnce = async (count: number, list: number) => {
  const made = await machines(count);
  const { gone, honest, chain, home, until, after } = made;
  home.used(honest.id);
  gone.welcome = () => Promise.resolve();
  const { ends, line } = lineOf(made);
  await until(() => line.box?.() === honest.id);
  honest.end.end();
  await ends.count(1);
  for (const box of chain) box.welcome = listAndEnd;
  after(honest, list, (end) => end.list());
  return made;
};

test.each([
  ['whose list takes 8 seconds', 0, 8],
  ['that is quick, and there are machines', 12, 2],
  ['whose list takes 8 seconds, and there are machines', 12, 8],
])('after one drop a box gets its line again, one %s', async (_, count, list) => {
  const { honest, chain, lines } = await droppedOnce(count, list);
  const { took } = await lines(() => gotWork(honest), 120);
  expect(took).toBeLessThan(60);
  expect(worked(chain)).toBe(false);
});

const reload = async (made: Machines): Promise<void> => {
  const { home, shelf } = made;
  const kept = await vi.waitFor(async () => {
    const again = await Home.open(shelf);
    expect(again?.boxes()).toEqual(home.boxes());
    return again;
  });
  if (kept === undefined) throw new Error('nothing was kept');
  made.seam = relaySeam(kept);
};

test('so it is after a reload', async () => {
  const made = await droppedOnce(12, 8);
  const { honest, lines, chain } = made;
  await reload(made);
  await lines(() => gotWork(honest), 120);
  expect(gotWork(honest)).toBe(true);
  expect(worked(chain)).toBe(false);
});

test('boxes that are not there use up the calls of one minute, and not of the next', async () => {
  const made = await machines(0);
  const { gone, honest, home, lines } = made;
  const nobody = await Promise.all(Array.from({ length: 70 }, () => person()));
  await home.take(
    nobody.map((one) => add(one, 'full', gone)),
    gone.id,
  );
  // As after a night in which it was away.
  home.hadTurn(honest.id);
  gone.welcome = listAndEnd;
  takesAMinute(made, 30);
  const { took } = await lines(() => gotWork(honest), 300);
  expect(took).toBeLessThan(240);
  expect(gotWork(gone)).toBe(false);
});

// Two machines that speak for each other can still get work, and then the line stays with them: a
// known limit (3-security, 4). In about one of thirty of these worlds they do.
const orWorked = (chain: readonly ScriptedBox[], isSo: () => boolean) => (): boolean =>
  isSo() || worked(chain);

test.each(Array.from({ length: 12 }, (_, at) => at + 1))(
  'a box that is awake is heard within as many turns as boxes were known then, seed %i',
  async (seed) => {
    const chance = numbers(seed);
    const made = await machines(10);
    const { honest, chain, home, relay, after, lines } = made;
    for (const box of chain) {
      box.isAwake = chance() < 0.8;
      box.welcome = any(made, chance, box);
    }
    after(honest, Math.ceil(chance() * 15), (end) => end.list());
    honest.isAwake = false;
    await lines(() => false, Math.ceil(chance() * 120));
    honest.isAwake = true;
    const known = home.boxes().length + home.inDispute().length;
    const turns = vi.spyOn(home, 'hadTurn');
    const before = relay.called().length;
    const isCalled = orWorked(chain, () => relay.called().slice(before).includes(honest.id));
    await lines(isCalled, 1200);
    expect(isCalled()).toBe(true);
    expect(turns.mock.calls.length).toBeLessThan(known);
    // And it is heard: its list says that the first was removed.
    const isHeard = orWorked(chain, () => home.inDispute().some(({ id }) => id === made.gone.id));
    await lines(isHeard, 1200);
    expect(isHeard()).toBe(true);
  },
  20_000,
);
