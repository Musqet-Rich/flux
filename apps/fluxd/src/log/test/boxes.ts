import type { Copier } from '../copier.ts';
import type { LogStore } from '../log-store.ts';
import type { LogWorld } from './logs.ts';
import { logs } from './logs.ts';
import type { Net } from './net.ts';
import { net } from './net.ts';

// Boxes with a store and a copier each, for the tests of copying, and questions about what they
// sent each other.

export interface TestBox {
  store: LogStore;
  copier: Copier;
  world: LogWorld;
}

export interface Boxes {
  lines: Net;
  isFull: (box: string) => boolean;
  start: (box: string) => TestBox;
  // Writes a setting, and tells the others as fluxd would. `size` makes the entry larger.
  write: (box: Pick<TestBox, 'store' | 'copier'>, value: number, size?: number) => void;
  // What was asked, of all or by one box.
  asked: (method: string, from?: string) => unknown[];
  // Whom it was asked of.
  askedOf: (method: string) => string[];
  // Who was sent entries without asking.
  told: () => string[];
  close: () => void;
}

const isFull = (box: string): boolean => box !== logs.limited;

// `now` is the clock of them all.
export const testBoxes = (now = (): number => 1000): Boxes => {
  const lines = net();
  const worlds: LogWorld[] = [];
  const asks = (method: string) =>
    lines.sent.flatMap(({ from, to, message }) =>
      message.sort === 'ask' && message.ask.method === method
        ? [{ from, to, params: message.ask.params }]
        : [],
    );
  return {
    lines,
    isFull,
    start: (box) => {
      const world = logs.world();
      worlds.push(world);
      const store = world.open({ box, now });
      return { store, copier: lines.add(box, store, isFull), world };
    },
    write: ({ store, copier }, value, size = 0) => {
      const body = { name: 'compact-at', value: 100_000 + value, filling: 'x'.repeat(size) };
      copier.wrote(store.append([{ kind: 'setting', body }]));
    },
    asked: (method, by) =>
      asks(method)
        .filter(({ from }) => (by ?? from) === from)
        .map(({ params }) => params),
    askedOf: (method) => asks(method).map(({ to }) => to),
    told: () => lines.sent.filter(({ message }) => message.sort === 'tell').map(({ to }) => to),
    close: () => {
      for (const world of worlds) world.close();
    },
  };
};
