import { ids } from './ids.ts';

// The link that lets a new member in (3-security, 3.1): `https://<relay>/#<box public key>.<secret>`.
// Browsers do not send what follows the `#`, so it is in no server's log. The secret works once,
// for ten minutes. Never write a link to a log.
//
// A later version may write more after a second dot, and 3.0 ignores it. It then connects, and the
// hello says which side is too old.

export interface PairingLink {
  // Scheme, host and port of the relay.
  relay: string;
  key: string;
  secret: string;
}

const longestLink = 4096;
// A relay on the same machine, for development, has no certificate.
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

const write = ({ relay, key, secret }: PairingLink): string => `${relay}/#${key}.${secret}`;

// Not `URL.parse`, which some browsers that can run the app do not have.
const parse = (text: string): URL | undefined => {
  try {
    return new URL(text);
  } catch {
    return undefined;
  }
};

// Nothing if it is not a pairing link.
const read = (input: unknown): PairingLink | undefined => {
  if (typeof input !== 'string' || input.length > longestLink) return undefined;
  const url = parse(input);
  if (url === undefined) return undefined;
  const { protocol, hostname, origin, pathname, search, hash, username, password } = url;
  if (protocol !== 'https:' && !(protocol === 'http:' && loopback.has(hostname))) return undefined;
  if (pathname !== '/' || search !== '' || username !== '' || password !== '') return undefined;
  const [key, secret] = hash.slice(1).split('.');
  if (!ids.isKey(key) || !ids.isSecret(secret)) return undefined;
  return { relay: origin, key, secret };
};

export const pairingLink: { write: typeof write; read: typeof read } = { write, read };
