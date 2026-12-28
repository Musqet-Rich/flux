import { ids } from './ids.ts';

// The link that lets a new member in (3-security, 3.1): `https://<relay>/#<box public key>.<secret>`.
// Browsers do not send what follows the `#`, so it is in no server's log. The secret works once,
// for ten minutes. Never write a link to a log.

export interface PairingLink {
  // Scheme, host and port of the relay.
  relay: string;
  key: string;
  secret: string;
}

const longestLink = 2048;
// A relay on the same machine, for development, has no certificate.
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

const write = ({ relay, key, secret }: PairingLink): string => `${relay}/#${key}.${secret}`;

// Nothing if it is not a pairing link.
const read = (input: unknown): PairingLink | undefined => {
  if (typeof input !== 'string' || input.length > longestLink) return undefined;
  const url = URL.parse(input);
  if (url === null) return undefined;
  const { protocol, hostname, origin, pathname, search, hash, username, password } = url;
  if (protocol !== 'https:' && !(protocol === 'http:' && loopback.has(hostname))) return undefined;
  if (pathname !== '/' || search !== '' || username !== '' || password !== '') return undefined;
  const [key, secret, ...rest] = hash.slice(1).split('.');
  if (!ids.isKey(key) || !ids.isSecret(secret) || rest.length > 0) return undefined;
  return { relay: origin, key, secret };
};

export const pairingLink: { write: typeof write; read: typeof read } = { write, read };
