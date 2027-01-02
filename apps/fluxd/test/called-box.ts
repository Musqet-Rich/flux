import { keyPair } from '@flux/protocol';
import { onTestFinished, vi } from 'vitest';

import type { BoxesAwake } from '../src/connection/boxes-awake.ts';
import { boxesAwake } from '../src/connection/boxes-awake.ts';
import type { Answering, MemberLine } from '../src/connection/member-line.ts';
import { OtherBox } from '../src/connection/other-box.ts';
import type { BadRelay, Caller } from './bad-relay.ts';
import { badRelay } from './bad-relay.ts';

// The ids of two boxes.
export const low = 'boxA-boxA_boxA-boxA_01';
export const high = 'boxB-boxB_boxB-boxB_02';

interface Line {
  answering: Answering;
  isClosed: () => boolean;
  // It was heard so many seconds ago.
  silentFor: (seconds: number) => void;
  hello: () => void;
}

export interface CalledBox {
  relay: BadRelay;
  // Chooses another one.
  choose: (url: URL) => void;
  // This box is not in its own room there, until this is called with nothing.
  isDueAt: (url?: URL) => void;
  other: OtherBox;
  others: BoxesAwake;
  isAwake: () => boolean | undefined;
  line: (by: MemberLine['by']) => Line;
  seconds: (count: number) => void;
  // The next call, which has come by then.
  callIn: (ms: number) => Promise<Caller>;
}

const lineTo = (other: OtherBox, id: string, by: MemberLine['by']): Line => {
  let [isClosed, silent] = [false, 0];
  const answering = other.serve({
    id,
    type: 'full',
    by,
    silent: () => silent,
    send: () => {},
    close: () => {
      isClosed = true;
      answering.gone();
    },
  });
  return {
    answering,
    isClosed: () => isClosed,
    silentFor: (seconds) => {
      silent = seconds;
    },
    hello: () => {
      answering.frame({ type: 'hello', version: '3.1.0', features: ['boxes'], clock: 5 });
    },
  };
};

// One other box, as the one with the id `self` calls it. The sockets are real, and the test moves the timers.
export const calledBox = async (self: string, now = (): number => 1000): Promise<CalledBox> => {
  const relay = await badRelay();
  let { url } = relay;
  let due: URL | undefined;
  const [own, its] = [await keyPair.make(), await keyPair.make()];
  const box = { id: self === low ? high : low, key: its.publicKey };
  const others = boxesAwake();
  const other = new OtherBox({
    self,
    own,
    box,
    others,
    now,
    relays: () => [url.origin],
    isDue: (at) => at === due?.origin,
    visit: () => ({
      joined: () => {},
      left: () => {},
      data: () => Promise.resolve(),
      over: () => {},
    }),
    serve: () => ({ frame: () => {}, gone: () => {} }),
  });
  onTestFinished(() => {
    other.close();
  });
  const seconds = (count: number): void => {
    for (const _ of Array.from({ length: count })) other.tick();
  };
  return {
    other,
    others,
    isAwake: () => others.of(box.id)?.awake,
    line: (by) => lineTo(other, box.id, by),
    seconds,
    relay,
    choose: (next) => {
      url = next;
    },
    isDueAt: (at) => {
      due = at;
    },
    callIn: (ms) => {
      vi.advanceTimersByTime(ms);
      return relay.callers.next();
    },
  };
};
