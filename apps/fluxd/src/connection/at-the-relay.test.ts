import type { Frame } from '@flux/protocol';
import { afterEach, expect, test } from 'vitest';

import type { BoxDoor } from '../../test/door-world.ts';
import { doorOfBox } from '../../test/door-world.ts';
import type { Inbox } from '../../test/inbox.ts';
import { inbox } from '../../test/inbox.ts';
import type { RealRelay } from '../../test/real-relay.ts';
import { callBox, realRelay } from '../../test/real-relay.ts';
import { RelayLine } from './relay-line.ts';

// With the relay itself, and in real time.

const open: RelayLine[] = [];

afterEach(() => {
  for (const line of open.splice(0)) line.close();
});

interface Hosted {
  line: RelayLine;
  // One more each time the room is ours.
  rooms: Inbox<void>;
}

// Gives it once the room is ours for the first time.
const hostAt = async (
  { url }: RealRelay,
  { box, door, warn }: Pick<BoxDoor, 'box' | 'door' | 'warn'>,
): Promise<Hosted> => {
  const rooms = inbox<void>();
  const line = new RelayLine({
    relay: url,
    box: box.id,
    own: box.pair,
    hosting: (room) => {
      rooms.put();
      return door.host(room);
    },
    warn,
  });
  open.push(line);
  await rooms.next();
  return { line, rooms };
};
const ask = (id: string): Frame => ({ type: 'req', id, method: 'sessions.list', params: {} });
const answer = (id: string): Frame => ({ type: 'res', id, ok: true, result: { of: id } });

test('two apps talk with the box at once, and neither hears the other', async () => {
  const [relay, world] = [await realRelay(), await doorOfBox()];
  const [a, b] = [await world.member(), await world.member()];
  const [one, two] = [await callBox(relay, a, world.box), await callBox(relay, b, world.box)];
  expect(await one.texts.next()).toBe('no_host');
  await hostAt(relay, world);
  expect(await one.texts.next()).toBe('host_joined');
  await Promise.all([one.greet(), two.greet()]);
  const served = [await world.served.next(), await world.served.next()];
  await Promise.all([one.say(ask('one')), two.say(ask('two'))]);
  await Promise.all(
    served.map(async ({ line, frames }) => {
      const frame = (await frames.next()) as { id: string };
      line.send(answer(frame.id));
    }),
  );
  expect(await one.read()).toEqual(answer('one'));
  expect(await two.read()).toEqual(answer('two'));
  world.box.members.remove(a.id);
  expect(await one.read()).toEqual({ type: 'removed' });
  await one.closed;
  served.find(({ line }) => line.id === b.id)?.line.send(answer('three'));
  expect(await two.read()).toEqual(answer('three'));
});

test('the relay stops and starts again, and the box comes back by itself', async () => {
  const [relay, world] = [await realRelay(), await doorOfBox()];
  const who = await world.member();
  const { rooms } = await hostAt(relay, world);
  const app = await callBox(relay, who, world.box);
  await app.greet();
  const { gone } = await world.served.next();
  await relay.stop();
  await Promise.all([gone, app.closed]);
  const again = await realRelay(relay.port);
  await rooms.next();
  const back = await callBox(again, who, world.box);
  await back.greet();
  await world.served.next();
  expect(world.warnings).toHaveLength(1);
});

test('what was sent to the host before does not cost an app its line with the next one', async () => {
  const [relay, world] = [await realRelay(), await doorOfBox()];
  const who = await world.member();
  const { line: first } = await hostAt(relay, world);
  const app = await callBox(relay, who, world.box);
  await app.greet();
  const { gone } = await world.served.next();
  const old = await Promise.all(['1', '2', '3'].map((id) => app.seal(ask(id))));
  first.close();
  await gone;
  expect(await app.texts.next()).toBe('host_left');
  await hostAt(relay, world);
  expect(await app.texts.next()).toBe('host_joined');
  for (const sealed of old) app.send(sealed);
  await app.greet();
  const { line, frames } = await world.served.next();
  line.send(answer('4'));
  expect(await app.read()).toEqual(answer('4'));
  expect(frames.size()).toBe(0);
});

test('of two programs with one key the later one stays, and the other says so', async () => {
  const [relay, world] = [await realRelay(), await doorOfBox()];
  const who = await world.member();
  await hostAt(relay, world);
  const app = await callBox(relay, who, world.box);
  await app.greet();
  const { gone } = await world.served.next();
  const other = await doorOfBox();
  await hostAt(relay, { ...other, box: world.box });
  await gone;
  expect(world.warnings).toEqual([expect.stringContaining('Only one of the two may run')]);
  expect(other.warnings).toEqual([]);
});
