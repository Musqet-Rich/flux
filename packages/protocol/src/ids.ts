import type { Guard } from './guards.ts';
import { guards } from './guards.ts';

// How the things of the network are named. All ids are safe in a URL, a file name and a log.
//
// - A member (3-security, 2.2): the first 22 characters of the base64url SHA-256 of its permanent
//   key. A box's id is also the name of its room at the relay.
// - A log: `<box id>.<random>` (1-log, 2.2). A session: `<id of the box it was opened on>-<random>`.
//   A box id may hold a `-` itself, so both are split by length, never by looking for the sign.
// - Everything else, such as a command, a turn, a message or a report: random.
//
// Keys, proofs and secrets are base64url without padding, and written in the one way that has no
// stray bits at the end.

const boxIdLength = 22;

const isMember = guards.isMatch(/^[\w-]{22}$/u);
const isLog = guards.isMatch(/^[\w-]{22}\.[\w-]{1,64}$/u);
const isSession = guards.isMatch(/^[\w-]{22}-[\w-]{1,64}$/u);
const isRandom = guards.isMatch(/^[\w-]{1,64}$/u);
// 32 bytes: a public key or an HMAC.
const isKey = guards.isMatch(/^[\w-]{42}[AEIMQUYcgkosw048]$/u);
// 16 bytes: a pairing secret or a nonce of the handshake.
const isSecret = guards.isMatch(/^[\w-]{21}[AQgw]$/u);

// The box that writes a log, or on which a session was opened.
const boxOf = (logOrSession: string): string => logOrSession.slice(0, boxIdLength);

export const ids: {
  isMember: Guard<string>;
  isLog: Guard<string>;
  isSession: Guard<string>;
  isRandom: Guard<string>;
  isKey: Guard<string>;
  isSecret: Guard<string>;
  boxOf: typeof boxOf;
} = { isMember, isLog, isSession, isRandom, isKey, isSecret, boxOf };
