import { guards } from './guards.ts';
import { ids } from './ids.ts';
import { limits } from './limits.ts';
import { protocolVersion } from './protocol-version.ts';
import type { Reading } from './read-json.ts';
import { readJson } from './read-json.ts';

// The text messages at the relay (2-messages-versions, 2.2), frozen at 3.0. Text is control and
// binary is data. A control message that the reader does not know comes out as `unknown`, and
// relay, host and guest ignore it: that is what lets a later 3.x add one. A refused one is
// ignored as well, except as the first message of a connection, which has to be a join.
//
// A message with a `type` is read by that alone, so a later one may use any other name in it, such
// as `ok` or `v`.

export type ToRelay =
  | { type: 'join'; role: 'guest' }
  | { type: 'join'; role: 'host'; key: string }
  // The answer to `prove`: an HMAC of the room's name.
  | { type: 'proof'; proof: string }
  | { type: 'drop'; guest: number }
  // A join from another major version. The relay answers `bad_version`.
  | { type: 'other_version'; v: number }
  | { type: 'unknown' };

export type FromRelay =
  // A one-time X25519 key. Only the holder of the host's private key can answer it.
  | { type: 'prove'; key: string }
  | { type: 'joined' }
  | { type: 'not_joined'; error: string }
  | { type: 'host_joined' | 'host_left' | 'no_host' }
  | { type: 'guest_joined' | 'guest_left'; guest: number }
  | { type: 'unknown' };

const badShape = { ok: false, refusal: 'bad_shape' } as const;
const unknown = { ok: true, value: { type: 'unknown' } } as const;

const isGuest = guards.isWhole(0, 0xff_ff_ff_ff);
const isVersion = guards.isWhole(1);
const isError = guards.isText(64);

const readJoin = (fields: Record<string, unknown>): Reading<ToRelay> => {
  const { v, role, key } = fields;
  if (!isVersion(v)) return badShape;
  if (v !== protocolVersion) return { ok: true, value: { type: 'other_version', v } };
  if (role === 'guest') return { ok: true, value: { type: 'join', role } };
  if (role !== 'host') return unknown;
  return ids.isKey(key) ? { ok: true, value: { type: 'join', role, key } } : badShape;
};

// What the relay reads, from a host or a guest.
const toRelay = (input: unknown): Reading<ToRelay> => {
  const json = readJson(input, limits.control);
  if (!json.ok) return json;
  const { data } = json.value;
  if (!guards.isRecord(data)) return badShape;
  const { v, proof, type, guest } = data;
  if (type === 'drop') return isGuest(guest) ? { ok: true, value: { type, guest } } : badShape;
  if (type !== undefined) return unknown;
  if (v !== undefined) return readJoin(data);
  if (proof === undefined) return unknown;
  return ids.isKey(proof) ? { ok: true, value: { type: 'proof', proof } } : badShape;
};

// What a host or a guest reads from the relay.
const fromRelay = (input: unknown): Reading<FromRelay> => {
  const json = readJson(input, limits.control);
  if (!json.ok) return json;
  const { data } = json.value;
  if (!guards.isRecord(data)) return badShape;
  const { ok, error, prove, type, guest } = data;
  if (type === 'host_joined' || type === 'host_left' || type === 'no_host') {
    return { ok: true, value: { type } };
  }
  if (type === 'guest_joined' || type === 'guest_left') {
    return isGuest(guest) ? { ok: true, value: { type, guest } } : badShape;
  }
  if (type !== undefined) return unknown;
  if (ok === true) return { ok: true, value: { type: 'joined' } };
  if (ok !== undefined) {
    return ok === false && isError(error)
      ? { ok: true, value: { type: 'not_joined', error } }
      : badShape;
  }
  if (prove === undefined) return unknown;
  return ids.isKey(prove) ? { ok: true, value: { type: 'prove', key: prove } } : badShape;
};

export const relayMessage: { toRelay: typeof toRelay; fromRelay: typeof fromRelay } = {
  toRelay,
  fromRelay,
};
