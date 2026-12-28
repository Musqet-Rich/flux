import type { Called, KeyPair, Newcomer } from '@flux/protocol';
import { handshake, keyPair } from '@flux/protocol';

import type { Box } from '../src/open-box.ts';
import type { Stranger } from '../src/pairing/line.ts';
import type { PairingDesk } from '../src/pairing/pairing-desk.ts';
import type { Queue } from './queue.ts';
import { queue } from './queue.ts';

type Bytes = Uint8Array<ArrayBuffer>;

// Somebody outside who calls the box over a line in memory.
export interface Phone {
  pair: KeyPair;
  at: Stranger;
  // Whether the box closed the line, and when it does.
  isClosed: () => boolean;
  closed: Promise<void>;
  got: Queue<Bytes>;
  // Takes the hello of the box.
  finish: () => Promise<Called>;
  // Sends `pair` and gives the digits on its screen.
  prove: (newcomer: Newcomer) => Promise<string>;
  // The next message of the box.
  read: () => Promise<unknown>;
}

export const phone = async (
  { box, desk, events }: { box: Box; desk: PairingDesk; events: string[] },
  as?: KeyPair,
): Promise<Phone> => {
  const pair = as ?? (await keyPair.make());
  const calling = await handshake.call(pair, box.pair.publicKey);
  const caller = await handshake.receive(calling.hello);
  if (caller.type !== 'caller') throw new TypeError('no caller');
  const got = queue<Bytes>();
  const closed = Promise.withResolvers<void>();
  let isClosed = false;
  const at = desk.take(caller, {
    send: (data) => {
      events.push('sent');
      got.put(data);
    },
    close: () => {
      events.push(isClosed ? 'closed twice' : 'closed');
      isClosed = true;
      closed.resolve();
    },
  });
  let called: Promise<Called> | undefined;
  const finish = (): Promise<Called> => {
    called ??= (async () => {
      const result = await calling.finish(await got.next());
      if (result.type !== 'secured') throw new TypeError(result.type);
      return result;
    })();
    return called;
  };
  return {
    pair,
    at,
    got,
    finish,
    closed: closed.promise,
    isClosed: () => isClosed,
    prove: async (newcomer) => {
      const { frame, digits } = await (await finish()).pair(newcomer);
      at.data(frame);
      return digits;
    },
    read: async () => {
      const { channel } = await finish();
      return JSON.parse(await channel.open(await got.next())) as unknown;
    },
  };
};
