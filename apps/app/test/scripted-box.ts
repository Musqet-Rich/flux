// A box that says what a test wants, over whatever carries its frames. Not a test itself.
import type { ChannelMessage, KeyPair, OpenPairing } from '@flux/protocol';
import { keyPair, memberId } from '@flux/protocol';

import { BoxEnd } from './box-end.ts';
import type { Way } from './box-end.ts';
import { Inbox } from './inbox.ts';

export interface Person {
  id: string;
  pair: KeyPair;
}

export const person = async (): Promise<Person> => {
  const pair = await keyPair.make();
  return { id: await memberId.of(pair.publicKey), pair };
};

// The record of a member that was added through `through`.
export const add = (
  { id, pair }: Person,
  type: string,
  through: Person,
  more: object = {},
): string =>
  JSON.stringify({
    kind: 'add',
    id,
    type,
    key: pair.publicKey,
    time: 1000,
    through: through.id,
    ...more,
  });

export const remove = ({ id }: Person): string => JSON.stringify({ kind: 'remove', id });

export class ScriptedBox implements Person {
  readonly id: string;
  readonly pair: KeyPair;
  // Its list, each record as text.
  records: string[] = [];
  isAwake = true;
  // While it is open the box answers strangers, and only them.
  pairing: OpenPairing | undefined;
  // Everyone who has called, in order.
  readonly calls = new Inbox<BoxEnd>();
  // What it says to the first frame of a caller, and then to each message.
  welcome: (end: BoxEnd) => Promise<void> = (end) => end.list();
  heard: (message: ChannelMessage, end: BoxEnd) => void = () => {};

  constructor({ id, pair }: Person) {
    this.id = id;
    this.pair = pair;
  }

  called(way: Way): BoxEnd {
    const end = new BoxEnd(this, way);
    this.calls.put(end);
    return end;
  }

  // The line that was made last.
  get end(): BoxEnd {
    const end = this.calls.all.at(-1);
    if (end === undefined) throw new Error('nobody has called');
    return end;
  }
}
