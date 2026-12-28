import type { KeyPair } from '@flux/protocol';
import { hostProof, keyPair, memberId, relayMessage } from '@flux/protocol';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { Client } from '../test/relay-client.ts';
import { relayClient } from '../test/relay-client.ts';
import type { RelayServer } from './create-relay-server.ts';
import { createRelayServer } from './create-relay-server.ts';

// The relay as the program starts it, with the real proof (2-messages-versions, 2.2).

let relay: RelayServer;
let port: number;

beforeEach(async () => {
  relay = createRelayServer({ appFolder: tmpdir(), trustProxy: false });
  port = await relay.listen(0);
});

afterEach(() => relay.close());

interface Asked {
  client: Client;
  prove: string;
}

// Says that it is the host of a room, and gives the relay's question.
const ask = async (room: string, key: string): Promise<Asked> => {
  const client = await relayClient.connect(port, `/v3/${room}`);
  client.send({ v: 3, role: 'host', key });
  const reading = relayMessage.fromRelay(await client.next());
  if (!reading.ok || reading.value.type !== 'prove') throw new TypeError('no question');
  return { client, prove: reading.value.key };
};

const box = async (): Promise<{ pair: KeyPair; room: string }> => {
  const pair = await keyPair.make();
  return { pair, room: await memberId.of(pair.publicKey) };
};

const host = async (pair: KeyPair, room: string): Promise<{ client: Client; proof: string }> => {
  const { client, prove } = await ask(room, pair.publicKey);
  const proof = (await hostProof.answer(pair, prove)) ?? '';
  client.send({ proof });
  expect(await client.next()).toBe('{"ok":true}');
  return { client, proof };
};

// The host still hears its guests, so nobody has taken its place.
const expectHost = async (client: Client, room: string): Promise<void> => {
  await relayClient.guest(port, room);
  expect(await client.next()).toMatch(/^\{"type":"guest_joined"/u);
};

const badProof = '{"ok":false,"error":"bad_proof"}';

test('the holder of the key hosts its room, and takes it over from an old connection', async () => {
  const { pair, room } = await box();
  const old = await host(pair, room);
  const { client } = await host(pair, room);
  expect((await old.client.closed).code).toBe(4001);
  await expectHost(client, room);
});

test("somebody else's key does not open the room", async () => {
  const [{ pair, room }, other] = await Promise.all([box(), box()]);
  const { client } = await host(pair, room);

  const ownKey = await relayClient.connect(port, `/v3/${room}`);
  ownKey.send({ v: 3, role: 'host', key: other.pair.publicKey });
  expect(await ownKey.next()).toBe('{"ok":false,"error":"bad_key"}');

  // It knows the public key, as every member does, and answers with its own private one.
  const asked = await ask(room, pair.publicKey);
  asked.client.send({ proof: await hostProof.answer(other.pair, asked.prove) });
  expect(await asked.client.next()).toBe(badProof);
  await expectHost(client, room);
});

test('an old answer does not count again', async () => {
  const { pair, room } = await box();
  const { client, proof } = await host(pair, room);
  const asked = await ask(room, pair.publicKey);
  asked.client.send({ proof });
  expect(await asked.client.next()).toBe(badProof);
  await expectHost(client, room);
});

test('an answer for one room does not open another', async () => {
  const [{ pair, room }, other] = await Promise.all([box(), box()]);
  const { client } = await host(pair, room);
  // A right answer, given at the same time by a box that is a host itself.
  const asked = await ask(room, pair.publicKey);
  const { proof } = await host(other.pair, other.room);
  asked.client.send({ proof });
  expect(await asked.client.next()).toBe(badProof);
  await expectHost(client, room);
});
