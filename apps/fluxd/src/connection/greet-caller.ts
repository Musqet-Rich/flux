import type { Caller, KeyPair, SecureChannel } from '@flux/protocol';
import { handshake } from '@flux/protocol';

import type { Members } from '../members/members.ts';
import { typeOf } from '../members/type-of.ts';

type Bytes = Uint8Array<ArrayBuffer>;

export interface GreetOptions {
  // Of this box.
  own: KeyPair;
  members: Members;
  // Whether one more may be answered now.
  mayAnswer: () => boolean;
}

export type Greeted =
  // No hello at all.
  | { type: 'bad' }
  | { type: 'stranger'; caller: Caller }
  // Whoever says that it is this member. Its first frame has to show it.
  // `first`: what is said before that.
  | { type: 'member'; id: string; hello?: Bytes; channel: SecureChannel; first?: string }
  // It has to go. `hello`: of another version, and this says which is ours.
  | { type: 'refused'; hello?: Bytes };

// What the first message of a caller comes to (3-security, 2.3).
export const greetCaller = async (
  data: Bytes,
  { own, members, mayAnswer }: GreetOptions,
): Promise<Greeted> => {
  const caller = await handshake.receive(data);
  if (caller.type === 'bad') return caller;
  if (caller.type === 'other_version') return { type: 'refused', hello: caller.hello };
  const { id } = caller;
  // These do not count among the answers: the pairing desk answers 20 at most, and only while a
  // pairing is open.
  if (members.standing(id) === 'stranger') return { type: 'stranger', caller };
  // This box does not serve a limited one yet.
  if (typeOf(members, id) === 'limited' || !mayAnswer()) return { type: 'refused' };
  const answered = await caller.answer(own);
  if (answered.type !== 'secured') return { type: 'refused' };
  return { type: 'member', id, hello: answered.hello, channel: answered.channel };
};
