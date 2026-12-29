// An app, its boxes and a relay in the test. Not a test itself.
import type { Frame } from '@flux/protocol';
import { vi } from 'vitest';

import type { Line, LineEvents, Seam } from '../src/connection/seam.ts';
import { Home } from '../src/line/home.ts';
import { relaySeam } from '../src/line/relay-seam.ts';
import { HandRelay } from './hand-relay.ts';
import { Inbox } from './inbox.ts';
import { MemoryShelf } from './memory-shelf.ts';
import type { Person } from './scripted-box.ts';
import { add, person, ScriptedBox } from './scripted-box.ts';

export const relayUrl = 'https://relay.invalid';

export interface Heard extends LineEvents {
  frames: Inbox<Frame>;
  // One for each time it was closed.
  ends: Inbox<true>;
}

export const listen = (): Heard => {
  const frames = new Inbox<Frame>();
  const ends = new Inbox<true>();
  return {
    frames,
    ends,
    frame: (frame) => {
      frames.put(frame);
    },
    closed: () => {
      ends.put(true);
    },
  };
};

export interface World {
  app: Person;
  // All full members. The app was paired at the first.
  boxes: ScriptedBox[];
  box: ScriptedBox;
  relay: HandRelay;
  shelf: MemoryShelf;
  home: Home;
  seam: Seam;
  // Opens a line and waits until both lists are exchanged with a box.
  open: (avoid?: readonly string[]) => Promise<Heard & { line: Line }>;
}

export const hello: Frame = {
  type: 'hello',
  version: '3.0.0',
  features: [],
  clock: 0,
  rcFormat: 1,
};
export const ask = (id: string, method = 'sessions.list'): Frame => ({
  type: 'req',
  id,
  method,
  params: {},
});

const pairBoxes = async (count: number): Promise<ScriptedBox[]> => {
  const people = await Promise.all(Array.from({ length: count }, () => person()));
  return people.map((one) => new ScriptedBox(one));
};

export const keepAll = (home: Home, boxes: readonly Person[]): void => {
  for (const { id: member } of boxes) home.answer({ is: 'keep', member });
};

// `isListed`: the app knows all the boxes from a visit before, and not only the one of its pairing.
// Then the operator has said of each of them that it is to be kept.
export const world = async (count = 1, isListed = true): Promise<World> => {
  const app = await person();
  const boxes = await pairBoxes(count);
  const [box] = boxes;
  if (box === undefined) throw new Error('a world has a box');
  const records = [...boxes.map((one) => add(one, 'full', box)), add(app, 'app', box)];
  for (const one of boxes) one.records = [...records];
  const relay = new HandRelay(...boxes);
  vi.stubGlobal('WebSocket', relay.WebSocket);
  const shelf = new MemoryShelf();
  const own = { pair: app.pair, relay: relayUrl, box: { id: box.id, key: box.pair.publicKey } };
  const home = await Home.keep(shelf, own);
  // From each, so that none depends on another.
  if (isListed) await Promise.all(boxes.map(({ id }) => home.take(records, id)));
  if (isListed) keepAll(home, boxes);
  const seam = relaySeam(home);
  const open: World['open'] = async (avoid) => {
    const heard = listen();
    const line = seam.open(heard, avoid);
    line.send(hello);
    const calls = boxes.map(({ calls: { all } }) => all.length);
    // Whichever box it is, it hears the hello of the app once both lists are exchanged.
    await Promise.any(
      boxes.map(async ({ calls: made }, at) => {
        const ends = await made.count((calls[at] ?? 0) + 1);
        await ends.at(-1)?.got.wait(({ type }) => type === 'hello');
      }),
    );
    return { ...heard, line };
  };
  return { app, boxes, box, relay, shelf, home, seam, open };
};
