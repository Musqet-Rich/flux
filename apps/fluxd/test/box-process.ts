import { FrontDoor } from '../src/connection/front-door.ts';
import { RelayLine } from '../src/connection/relay-line.ts';
import { openBox } from '../src/open-box.ts';

// A program with a box at the relay, to be killed: `box-process.ts <folder> <relay> <key of an
// app>`. It says who it is once the room is its own, and answers any request with 7 MB.
const [folder = '', relay = '', key = ''] = process.argv.slice(2);
const box = await openBox(folder, () => 1000);
await box.members.add({ key, type: 'app', name: undefined });
const warn = (): void => {};
const door = new FrontDoor({
  self: box.id,
  own: box.pair,
  members: box.members,
  warn,
  saidRemoved: () => {},
  stranger: (_, line) => {
    line.close();
    return { data: () => {}, gone: () => {} };
  },
  serve: (line) => ({
    frame: () => {
      for (const _ of Array.from({ length: 700 })) {
        line.send({ type: 'live', topic: 'stream', data: 'x'.repeat(10_000) });
      }
    },
    gone: () => {},
  }),
});
export const relayLine: RelayLine = new RelayLine({
  relay: new URL(relay),
  box: box.id,
  own: box.pair,
  warn,
  hosting: (room) => {
    process.stdout.write(`${JSON.stringify({ id: box.id, key: box.pair.publicKey })}\n`);
    return door.host(room);
  },
});
