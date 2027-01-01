import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

import type { InTime } from './in-time.ts';
import { v2Greet } from './v2-greet.ts';
import { v2Line } from './v2-line.ts';
import type { V2Protocol } from './v2-protocol.ts';
import type { V2Device } from './v2-talk.ts';
import { v2Talk } from './v2-talk.ts';

export interface PairedDevice {
  readonly connect: () => Promise<V2Device>;
  // Once, with the first connection.
  readonly pair: (device: V2Device) => Promise<void>;
}

// A phone that is paired with V2, without its screen.
export const v2Device = async (
  protocolFile: string,
  link: string,
  inTime: InTime,
): Promise<PairedDevice> => {
  const protocol = (await import(pathToFileURL(protocolFile).href)) as V2Protocol;
  const { base64url, handshake, pairing, room } = protocol;
  const { origin, hash } = new URL(link);
  const payload = pairing.parse(hash);
  assert.ok(payload, 'V2 gave a link that it cannot read itself');
  const { boxPub, secret } = payload;
  const keys = await handshake.generateKeyPair(true);

  const connect = async (): Promise<V2Device> => {
    const socket = new WebSocket(`${origin.replace('http:', 'ws:')}/ws/${await room.id(boxPub)}`);
    const line = v2Line(socket);
    const opened = new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve);
      socket.addEventListener('error', reject);
    });
    await inTime('the relay of V2 takes the device', opened);
    socket.send(JSON.stringify({ v: protocol.protocolVersion, role: 'guest' }));
    await inTime('the relay of V2 lets the device in', line.until('{"ok":true}'));
    const greeted = v2Greet(protocol, { keys, boxPub }, socket, line);
    return v2Talk(socket, line, await inTime('V2 greets the device', greeted), inTime);
  };

  return {
    connect,
    pair: async (device: V2Device): Promise<void> => {
      const proof = await pairing.proof(secret, keys.publicKey, boxPub);
      await device.ask('pair.request', {
        devPub: base64url.encode(keys.publicKey),
        proof: base64url.encode(proof),
      });
    },
  };
};
