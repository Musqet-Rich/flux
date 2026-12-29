import { roomPath } from '@flux/protocol';
import { expect, test } from 'vitest';

import { Home } from '../../src/line/home.ts';
import { relaySeam } from '../../src/line/relay-seam.ts';
import type { Heard } from '../line-world.ts';
import { ask, listen } from '../line-world.ts';
import { MemoryShelf } from '../memory-shelf.ts';
import { add, person, remove, ScriptedBox } from '../scripted-box.ts';
import { host } from './host.ts';
import { realRelay } from './real-relay.ts';

// The relay's own number (2-messages-versions, 2.4).
const perMinute = 30;

// Calls until the relay lets nobody from this address in.
const takeAll = async (port: number): Promise<void> => {
  const isIn = await new Promise<boolean>((resolve) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}${roomPath.of('x'.repeat(22))}`);
    socket.addEventListener('open', () => {
      resolve(true);
      socket.close();
    });
    socket.addEventListener('error', () => {
      resolve(false);
    });
  });
  if (isIn) await takeAll(port);
};

// `gone` was removed. The two others know, and are at the relay all the time.
const removed = async () => {
  const relay = await realRelay(perMinute);
  const [app, ...three] = await Promise.all([person(), person(), person(), person()]);
  const [gone, ...others] = three.map((each) => new ScriptedBox(each)) as [
    ScriptedBox,
    ScriptedBox,
    ScriptedBox,
  ];
  const boxes = [gone, ...others];
  const list = [...boxes.map((box) => add(box, 'full', gone)), add(app, 'app', gone)];
  const paired = { id: gone.id, key: gone.pair.publicKey };
  const own = { pair: app.pair, relay: relay.url, box: paired };
  const home = await Home.keep(new MemoryShelf(), own);
  for (const box of boxes) box.records = [...list];
  await Promise.all(boxes.map(({ id }) => home.take(list, id)));
  gone.records.push(...others.map((other) => remove(other)));
  for (const other of others) other.records.push(remove(gone));
  const worked: string[] = [];
  for (const box of boxes) {
    box.heard = ({ type }) => {
      if (type === 'req') worked.push(box.id);
    };
  }
  const arrive = () => Promise.all(boxes.map((box) => host(relay.port, box)));
  await arrive();
  const seam = relaySeam(home);
  const line = (): Heard => {
    const heard = listen();
    seam.open(heard).send(ask('work', 'command.send'));
    return heard;
  };
  return { relay, gone, others, home, worked, arrive, line };
};

// One after the other, as the app tries again.
const inARow = async (times: number, line: () => Heard): Promise<void> => {
  await line().ends.count(1);
  if (times > 1) await inARow(times - 1, line);
};

test('a removed box that uses up the calls of the app gets no work, and only delays it', async () => {
  const { relay, gone, others, home, worked, arrive, line } = await removed();
  gone.welcome = async (end) => {
    await takeAll(relay.port);
    await end.list();
  };
  await inARow(4, line);
  // It was called by the first line only: the lines after it ask the others first.
  expect(gone.calls.all).toHaveLength(1);
  expect(others.flatMap(({ calls }) => calls.all)).toEqual([]);
  expect(worked).toEqual([]);

  // The relay's count begins anew, here because the relay does.
  await relay.restart();
  await arrive();
  await line().ends.count(1);
  expect(others.map(({ calls }) => calls.all.length)).toEqual([1, 1]);
  expect(home.isRemoved()).toBe(false);
  expect(home.boxes().map(({ id }) => id)).not.toContain(gone.id);
  expect(worked).toEqual([]);
});
