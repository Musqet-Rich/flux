import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { handshakeVersion } from './handshake-version.ts';
import { ids } from './ids.ts';
import { limits } from './limits.ts';
import type { Reading } from './read-json.ts';
import { readJson } from './read-json.ts';

// The two opening messages of the encrypted channel (3-security, 2.3), sent in the clear and
// frozen at 3.0. Their exact bytes go into the keys, so whoever derives keys hashes what was sent
// and received, never a copy written again from these fields.
//
// What must stay true of the hello of every later version, or a 3.0 box cannot tell that it is
// one and answers nothing: it is a JSON record that `readJson` takes, of at most `limits.hello`
// bytes, and its `v` is a whole number from 1.

// From the side that connects. `key` is its permanent key, `once` the key for this connection.
// `commit` is the SHA-256 of 32 random bytes, new for every connection. Only a new member ever shows
// them, in `pair`, and only then can the box work out the six digits (3-security, 3.1). It is there on
// every connection, so that nobody on the way can tell a pairing from any other.
export interface OpeningHello {
  v: number;
  key: string;
  once: string;
  nonce: string;
  commit: string;
}

// From the box that was called. It does not name its permanent key: the caller has that from the
// pairing link or the member list, and must not take it from here.
export interface AnsweringHello {
  v: number;
  once: string;
  nonce: string;
}

// The other side speaks another version. A box answers with its own hello and both stop there,
// each knowing which of them to update.
export interface OtherVersion {
  v: number;
  otherVersion: true;
}

const isVersion = guards.isWhole(1);
const isOpening = guards.isShape<OpeningHello>({
  v: isVersion,
  key: ids.isKey,
  once: ids.isKey,
  nonce: ids.isSecret,
  commit: ids.isKey,
});
const isAnswering = guards.isShape<AnsweringHello>({
  v: isVersion,
  once: ids.isKey,
  nonce: ids.isSecret,
});

const read = <T>(input: unknown, guard: Guard<T>): Reading<T | OtherVersion> => {
  const json = readJson(input, limits.hello);
  if (!json.ok) return json;
  const { data } = json.value;
  // Only `v` has a meaning in a hello of another version.
  if (guards.isRecord(data) && isVersion(data['v']) && data['v'] !== handshakeVersion) {
    return { ok: true, value: { v: data['v'], otherVersion: true } };
  }
  return guard(data) ? { ok: true, value: data } : { ok: false, refusal: 'bad_shape' };
};

const opening = (input: unknown): Reading<OpeningHello | OtherVersion> => read(input, isOpening);

const answering = (input: unknown): Reading<AnsweringHello | OtherVersion> =>
  read(input, isAnswering);

export const handshakeHello: { opening: typeof opening; answering: typeof answering } = {
  opening,
  answering,
};
