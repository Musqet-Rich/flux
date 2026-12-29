import { expect, test, vi } from 'vitest';

import { relaySeam } from '../../src/line/relay-seam.ts';
import type { Trial } from '../../src/line/shelf.ts';
import { Pairing } from '../../src/pair/pairing.ts';
import { hello, listen } from '../line-world.ts';
import { MemoryShelf } from '../memory-shelf.ts';
import { pairingBox } from '../pairing-box.ts';
import { pairingAt } from '../pairing-world.ts';
import { host } from './host.ts';
import { realRelay } from './real-relay.ts';

const trial: Trial = (value) => Promise.resolve(structuredClone(value));

test('a browser is paired through the real relay, and then has a line', async () => {
  const relay = await realRelay();
  const { box, link, approve } = await pairingBox(relay.url);
  await host(relay.port, box);
  const send = vi.spyOn(WebSocket.prototype, 'send');
  const given = link();
  const shelf = new MemoryShelf();
  const name = 'A browser';
  const pairing = new Pairing({ link: given, shelf, trial, name, before: undefined });
  pairing.start();
  const { digits } = await pairingAt(pairing, 'digits');
  await box.end.got.count(1);
  expect(box.end.candidate?.digits).toBe(digits);
  await approve();
  const { home } = await pairingAt(pairing, 'joined');
  const line = relaySeam(home).open(listen());
  line.send(hello);
  const [, end] = await box.calls.count(2);
  await end?.got.wait(({ type }) => type === 'hello');
  line.close();

  // The relay is told none of it.
  const carried = await new Blob(
    send.mock.calls.map(([data]) => new Blob([data as string])),
  ).text();
  for (const secret of [given.secret, digits, 'A browser']) expect(carried).not.toContain(secret);
});
