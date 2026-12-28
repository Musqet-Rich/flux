import { channelMessage } from '../channel-message.ts';
import type { DoorMessage } from '../door-message.ts';
import { base64url } from './base64url.ts';
import type { Answered, Bad, Caller } from './handshake.ts';
import type { KeyPair } from './key-pair.ts';
import { pairingProof } from './pairing-proof.ts';

// Pairing while it is open at a box, for one new member (3-security, 3.1). While it is open the box
// answers strangers, and only through `answer` here, so that each one is counted.

export interface OpenPairing {
  // For the link.
  secret: string;
  // Answers a stranger. Nothing, and so silence, once pairing has ended.
  answer: (caller: Caller) => Promise<Answered | Bad | undefined>;
  // Takes the first message of a connection that `answer` made. A stranger may send only `pair`, so
  // anything but a good one is a wrong try: no digits, and the connection is closed.
  check: (from: Answered, text: string) => Promise<Candidate | undefined>;
  // Why it lets nobody through from now on, for the operator. Nothing while it still can.
  ended: () => PairingEnd | undefined;
}

// Who the operator is asked about. The approval is for this key on this connection only.
export interface Candidate {
  key: string;
  // Never swapped for others on the screen that asks.
  digits: string;
  name?: string | undefined;
  as?: 'app' | 'box' | undefined;
}

export type PairingEnd = 'used' | 'wrong_tries' | 'too_many_connections' | 'too_late';

const secretLength = 16;
const mostTries = 3;
// Each one is a chance of one in a million that its digits are the ones somebody wants. So they are
// counted when they are answered: whoever does not like its digits can leave without a `pair`.
const mostAnswers = 20;
const lasts = 10 * 60_000;

const readPair = (text: string): Extract<DoorMessage, { type: 'pair' }> | undefined => {
  const message = channelMessage(text);
  return message.ok && message.value.type === 'pair' ? message.value : undefined;
};

// `now` gives milliseconds.
export const openPairing = (own: KeyPair, now: () => number = Date.now): OpenPairing => {
  const secret = base64url.encode(crypto.getRandomValues(new Uint8Array(secretLength)));
  const start = now();
  let answers = 0;
  let tries = 0;
  let used = false;
  const ended = (): PairingEnd | undefined => {
    const age = now() - start;
    if (used) return 'used';
    if (tries >= mostTries) return 'wrong_tries';
    if (answers > mostAnswers) return 'too_many_connections';
    // A clock that was put back ends it too, or the link could last longer than it says.
    return age < 0 || age >= lasts ? 'too_late' : undefined;
  };
  const answer = async (caller: Caller): Promise<Answered | Bad | undefined> => {
    // Before anything is awaited, so that many at once are counted too.
    answers += 1;
    return ended() === undefined ? caller.answer(own) : undefined;
  };
  const check = async (from: Answered, text: string): Promise<Candidate | undefined> => {
    if (ended() !== undefined) return undefined;
    // Before anything is awaited here too.
    tries += 1;
    const pair = readPair(text);
    if (pair === undefined) return undefined;
    const { proof, reveal, name, as } = pair;
    const digits = await from.digits(reveal);
    const right = await pairingProof.fits(proof, { secret, member: from.key, box: own.publicKey });
    // Only the first right one counts, also when two are looked at side by side.
    if (digits === undefined || !right || used) return undefined;
    used = true;
    return { key: from.key, digits, name, as };
  };
  return { secret, answer, check, ended };
};
