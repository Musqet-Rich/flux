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
  // When it ends by itself, by `now`.
  until: number;
  // Answers a stranger. Nothing, and so silence, once pairing has ended.
  answer: (caller: Caller) => Promise<Answered | Bad | undefined>;
  // Takes the first message of a connection that `answer` made here, and refuses any other. A
  // stranger may send only `pair`, so anything but a good one is a wrong try: no digits, and the
  // connection is closed.
  check: (from: Answered, text: string) => Promise<Candidate | undefined>;
  // Why it lets nobody through from now on, for the operator. Nothing while it still can, and always
  // the first reason. The box then closes every connection that `answer` made, but for that of the
  // candidate who waits for approval.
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

const read = async (
  from: Answered,
  text: string,
  { secret, box }: { secret: string; box: string },
): Promise<Candidate | undefined> => {
  const pair = readPair(text);
  if (pair === undefined) return undefined;
  const { proof, reveal, name, as } = pair;
  const digits = await from.digits(reveal);
  const right = await pairingProof.fits(proof, { secret, member: from.key, box });
  return digits !== undefined && right ? { key: from.key, digits, name, as } : undefined;
};

// `now` gives milliseconds.
export const openPairing = (own: KeyPair, now: () => number = Date.now): OpenPairing => {
  const secret = base64url.encode(crypto.getRandomValues(new Uint8Array(secretLength)));
  const start = now();
  // Those it answered itself. One held over from an earlier pairing would be a chance too many.
  const answered = new WeakSet<object>();
  let answers = 0;
  let tries = 0;
  let wrong = 0;
  // The first reason stays, or the operator would look for the wrong cause.
  let end: PairingEnd | undefined;
  const ended = (): PairingEnd | undefined => {
    const age = now() - start;
    // A clock that was put back ends it too, or the link could last longer than it says.
    if (age < 0 || age >= lasts) end ??= 'too_late';
    return end;
  };
  const answer = async (caller: Caller): Promise<Answered | Bad | undefined> => {
    if (ended() !== undefined) return undefined;
    // Before anything is awaited, so that many at once are counted too.
    answers += 1;
    if (answers > mostAnswers) {
      end = 'too_many_connections';
      return undefined;
    }
    const result = await caller.answer(own);
    // Or it would come out after the box has closed all the others.
    if (ended() !== undefined) return undefined;
    answered.add(result);
    return result;
  };
  const check = async (from: Answered, text: string): Promise<Candidate | undefined> => {
    if (ended() !== undefined || !answered.has(from) || tries >= mostTries) return undefined;
    // Before anything is awaited here too.
    tries += 1;
    const found = await read(from, text, { secret, box: own.publicKey });
    if (found === undefined) {
      wrong += 1;
      if (wrong >= mostTries) end ??= 'wrong_tries';
      return undefined;
    }
    // Only the first right one counts, also when two are looked at side by side, and none once
    // pairing has ended.
    if (ended() !== undefined) return undefined;
    end = 'used';
    return found;
  };
  return { secret, until: start + lasts, answer, check, ended };
};
