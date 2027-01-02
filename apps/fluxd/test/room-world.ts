import { onTestFinished } from 'vitest';

import type { Frame } from '@flux/protocol';
import type { BoxRoom } from '../src/connection/box-room.ts';
import { boxRoom } from '../src/connection/box-room.ts';
import { boxesAwake } from '../src/connection/boxes-awake.ts';
import type { MemberLine } from '../src/connection/member-line.ts';
import type { Box } from '../src/open-box.ts';
import { openBox } from '../src/open-box.ts';
import { tempFolder } from './temp-folder.ts';

export interface RoomOfBox {
  box: Box;
  room: BoxRoom;
  // The lines that are served now.
  lines: ReadonlySet<MemberLine>;
  // Chooses another relay. The box itself moves there a few seconds later.
  choose: (relay: URL) => void;
}

// Every box says it. Without it the other does not know that this one is awake, and so keeps two lines to it if
// both have called.
const hello: Frame = { type: 'hello', version: '3.0.0', features: [], clock: 1 };

// A box in its room at this relay, with its calls to the others. `prepare` is before it goes there.
export const roomOfBox = async (
  first: URL,
  prepare: (box: Box) => Promise<unknown> = () => Promise.resolve(),
): Promise<RoomOfBox> => {
  const box = await openBox(await tempFolder());
  await prepare(box);
  const lines = new Set<MemberLine>();
  const watching: Parameters<Box['log']['store']['watch']>[0][] = [];
  let relay = first;
  const room = boxRoom({
    self: box.id,
    own: box.pair,
    members: box.members,
    store: {
      watch: (changed) => {
        watching.push(changed);
        return () => {};
      },
    },
    others: boxesAwake(),
    now: () => 1000,
    relays: () => [relay.origin],
    warn: () => {},
    serve: (line) => {
      lines.add(line);
      line.send(hello);
      return {
        frame: () => {},
        gone: () => {
          lines.delete(line);
        },
      };
    },
  });
  const close = room.open();
  onTestFinished(() => {
    close();
    box.close();
  });
  return {
    box,
    room,
    lines,
    choose: (next) => {
      relay = next;
      for (const changed of watching) changed({ kinds: new Set(['setting']) } as never);
    },
  };
};
