import type { Frame } from '@flux/protocol';
import { channelMessage } from '@flux/protocol';

import type { LineEvents, OpenLine } from '../../../packages/pretend-fluxd/src/index.ts';
import type { Person } from './people.ts';
import type { Caller, RealRelay } from './real-relay.ts';
import { callBox } from './real-relay.ts';

const isFrame = (message: { type: string }): message is Frame =>
  ['hello', 'req', 'res', 'live'].includes(message.type);

export interface Reached {
  id: string;
  pair: { publicKey: string };
}

// The seam of the app, with all that is between it and a real box: the relay, the handshake, the
// lists of members and the sealed channel. What is sent waits until the line is there.
export const appLine =
  (relay: RealRelay, who: Person, box: Reached) =>
  (events: LineEvents): OpenLine => {
    const opening = (async (): Promise<Caller> => {
      const caller = await callBox(relay, who, box);
      await caller.greet();
      return caller;
    })();
    const listen = async (caller: Caller): Promise<void> => {
      const reading = channelMessage(JSON.stringify(await caller.read()));
      if (!reading.ok) throw new TypeError('a box sent what makes no sense');
      if (isFrame(reading.value)) events.frame(reading.value);
      await listen(caller);
    };
    void opening.then(listen);
    // Without the box the line is over, though the relay would go on with it.
    const over = async (caller: Caller): Promise<void> => {
      const left = async (): Promise<void> => {
        if ((await caller.texts.next()) !== 'host_left') await left();
      };
      await Promise.race([caller.closed, left()]);
      events.closed();
    };
    void opening.then(over);
    let last: Promise<unknown> = opening;
    return {
      box: () => box.id,
      send: (message) => {
        // One after the other, as they are sealed with a number.
        last = last.then(async () => (await opening).say(message));
      },
      close: () => {
        void opening.then(({ close }) => {
          close();
          return null;
        });
      },
    };
  };
