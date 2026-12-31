import type { Called, KeyPair } from '@flux/protocol';
import { handshake } from '@flux/protocol';

import type { Inbox } from './inbox.ts';

type Bytes = Uint8Array<ArrayBuffer>;

// The other end of a line of the box: an app, or another box. It knows nothing of what carries it.
export interface Talk {
  // Sends its hello, and takes the hello of the box.
  call: () => Promise<Called>;
  seal: (message: object) => Promise<Bytes>;
  say: (message: object) => Promise<void>;
  // The next message of the box.
  read: () => Promise<Record<string, unknown>>;
  // `call`, then both lists: gives the box's message with its list.
  greet: (records?: string[]) => Promise<Record<string, unknown>>;
}

export const talk = (
  pair: KeyPair,
  box: string,
  // `say` waits for what `send` gives. In a room without a relay that is until the box has dealt with it,
  // or a test could go on while the box is still at it.
  { send, got }: { send: (data: Bytes) => void | Promise<void>; got: Inbox<Bytes> },
): Talk => {
  let called: Called | undefined;
  const channel = (): Called['channel'] => {
    if (called === undefined) throw new TypeError('not called yet');
    return called.channel;
  };
  const call = async (): Promise<Called> => {
    const calling = await handshake.call(pair, box);
    void send(calling.hello);
    const result = await calling.finish(await got.next());
    if (result.type !== 'secured') throw new TypeError(result.type);
    called = result;
    return result;
  };
  const seal = (message: object): Promise<Bytes> => channel().seal(JSON.stringify(message));
  const say = async (message: object): Promise<void> => {
    await send(await seal(message));
  };
  const read = async (): Promise<Record<string, unknown>> =>
    JSON.parse(await channel().open(await got.next())) as Record<string, unknown>;
  return {
    call,
    seal,
    say,
    read,
    greet: async (records = []) => {
      await call();
      await say({ type: 'members', records: [], more: true });
      const list = await read();
      await say({ type: 'members', records });
      return list;
    },
  };
};
