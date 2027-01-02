import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, onTestFinished, test, vi } from 'vitest';

import { badRelay } from '../../test/bad-relay.ts';
import type { BoxDoor } from '../../test/door-world.ts';
import { doorOfBox } from '../../test/door-world.ts';
import { person } from '../../test/people.ts';
import { realRelay } from '../../test/real-relay.ts';
import type { WhyOver } from './relay-socket.ts';
import { RelaySocket } from './relay-socket.ts';

const at = (
  { url: relay }: { url: URL },
  { box, door }: BoxDoor,
  other: { id: string; pair: { publicKey: string } },
  over: (why: WhyOver) => void = () => {},
): RelaySocket => {
  const isGuest = other.id !== box.id;
  const socket = new RelaySocket({
    relay,
    box: other.id,
    own: box.pair,
    isGuest,
    hosting: (room) =>
      isGuest ? door.visit(room, { id: other.id, key: other.pair.publicKey }) : door.host(room),
    over,
  });
  onTestFinished(() => {
    socket.close();
  });
  return socket;
};

const meet = async (
  one: BoxDoor,
  other: BoxDoor,
  type: 'full' | 'limited' = 'full',
): Promise<void> => {
  await one.box.members.add({ key: other.box.pair.publicKey, type, name: undefined });
};

test('a box that is called gives and gets the list, and both are served', async () => {
  const [relay, here, there] = [await realRelay(), await doorOfBox(), await doorOfBox()];
  await meet(here, there);
  await meet(there, here);
  const [mine, theirs] = [await here.member(), await there.member()];
  // Nobody is there yet.
  at(relay, here, there.box);
  const hosted = at(relay, there, there.box);
  const [atUs, atThem] = [await here.served.next(), await there.served.next()];
  expect([atUs.line.id, atUs.line.type, atUs.line.by]).toEqual([there.box.id, 'full', 'us']);
  expect([atThem.line.id, atThem.line.type, atThem.line.by]).toEqual([here.box.id, 'full', 'them']);
  expect(here.box.members.standing(theirs.id)).toBe('served');
  expect(there.box.members.standing(mine.id)).toBe('served');

  atUs.line.send({ type: 'live', topic: 'copying', data: { left: 1 } });
  expect(await atThem.frames.next()).toMatchObject({ data: { left: 1 } });
  // What is new here goes to the box that was called, and the other way round.
  here.door.pass(here.box.members.remove(mine.id));
  there.door.pass(there.box.members.remove(theirs.id));
  await vi.waitFor(() => {
    expect(there.box.members.standing(mine.id)).toBe('removed');
    expect(here.box.members.standing(theirs.id)).toBe('removed');
  });

  hosted.close();
  await atUs.gone;
  // The same call goes on once the box is there again.
  at(relay, there, there.box);
  expect((await here.served.next()).line.by).toBe('us');
  expect([...here.warnings, ...there.warnings]).toEqual([]);
});

test('a line to a box ends at once when that is removed here', async () => {
  const [relay, here, there] = [await realRelay(), await doorOfBox(), await doorOfBox()];
  await meet(here, there);
  await meet(there, here);
  at(relay, there, there.box);
  at(relay, here, there.box);
  const { gone, line, frames } = await here.served.next();
  const atThem = await there.served.next();
  // Nothing is under way any more that would end it too.
  line.send({ type: 'live', topic: 'copying', data: { left: 1 } });
  await atThem.frames.next();
  atThem.line.send({ type: 'live', topic: 'copying', data: { left: 2 } });
  await frames.next();
  here.box.members.remove(there.box.id);
  await expect(gone).resolves.toBeUndefined();
  expect(line.id).toBe(there.box.id);
});

type Pair = Record<'here' | 'there', BoxDoor>;

test.each<[string, (pair: Pair) => Promise<unknown>]>([
  ['a stranger', () => Promise.resolve()],
  ['a limited box', ({ here, there }) => meet(there, here, 'limited')],
  [
    'a removed box',
    async ({ here, there }) => {
      await meet(there, here);
      there.box.members.remove(here.box.id);
    },
  ],
])('%s that calls is not served and learns nothing', async (_, prepare) => {
  const [relay, here, there] = [await realRelay(), await doorOfBox(), await doorOfBox()];
  await meet(here, there);
  await prepare({ here, there });
  const theirs = await there.member();
  at(relay, there, there.box);
  await new Promise<string>((resolve) => {
    at(relay, here, there.box, resolve);
  });
  expect([here.served.size(), there.served.size()]).toEqual([0, 0]);
  expect(here.box.members.standing(theirs.id)).toBe('stranger');
});

test('whoever answers without the key of that box gets no list', async () => {
  const [relay, here, there] = [await realRelay(), await doorOfBox(), await doorOfBox()];
  await meet(here, there);
  await meet(there, here);
  const mine = await here.member();
  at(relay, there, there.box);
  const { pair } = await person();
  await new Promise<string>((resolve) => {
    at(relay, here, { id: there.box.id, pair }, resolve);
  });
  expect([here.served.size(), there.served.size()]).toEqual([0, 0]);
  expect(there.box.members.standing(mine.id)).toBe('stranger');
});

test('a box that takes the call and says nothing is given up after ten seconds', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const [relay, here, there] = [await badRelay(), await doorOfBox(), await doorOfBox()];
  await meet(here, there);
  const { promise: over, resolve } = Promise.withResolvers<string>();
  at(relay, here, there.box, resolve);
  const caller = await relay.callers.next();
  await caller.letIn();
  // Its hello.
  await caller.data.next();
  vi.advanceTimersByTime(9000);
  await caller.ping();
  expect(caller.socket.readyState).toBe(caller.socket.OPEN);
  vi.advanceTimersByTime(1000);
  expect(await over).toBe('lost');
});

test.each([
  [429, 'refused'],
  [502, 'unreachable'],
])('a relay that answers a call with %i: %s', async (status, expected) => {
  const server = createServer();
  server.on('upgrade', (_, socket) => {
    socket.end(`HTTP/1.1 ${String(status)} No\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  onTestFinished(() => {
    server.close();
  });
  const { port } = server.address() as AddressInfo;
  const [here, there] = [await doorOfBox(), await doorOfBox()];
  const why = await new Promise<string>((resolve) => {
    at({ url: new URL(`http://127.0.0.1:${String(port)}`) }, here, there.box, resolve);
  });
  expect(why).toBe(expected);
});
