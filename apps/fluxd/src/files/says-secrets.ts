import { sep } from 'node:path';

const folders = new Set(['.ssh', '.aws', '.gnupg', '.kube', '.docker']);

const names = new Set([
  '.netrc',
  '_netrc',
  '.npmrc',
  '.pypirc',
  '.pgpass',
  '.htpasswd',
  '.git-credentials',
  '.credentials',
  '.credentials.json',
  'credentials',
  'credentials.json',
]);

const isKey = /\.(?:pem|key|p12|pfx|ppk|jks|keystore|kdbx)$/u;
const isOwnKey = /^id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?$/u;
// Also `.envrc`, and `.env_local` or `.env-local`. The second is how a repo shows which fields there are, with nothing in them.
const isSettings = /^\.env(?:rc|[._-].+)?$|\.env$/u;
const isExample = /\.(?:example|sample|template|dist)$/u;

const isSecret = (name: string): boolean =>
  names.has(name) ||
  isKey.test(name) ||
  isOwnKey.test(name) ||
  (isSettings.test(name) && !isExample.test(name));

// Whether the name of this file, or of a folder it is in, says that it holds passwords or keys. Some
// disks take them in any capitals.
export const saysSecrets = (path: string): boolean => {
  const parts = path.toLowerCase().split(sep);
  return isSecret(parts.at(-1) ?? '') || parts.slice(0, -1).some((part) => folders.has(part));
};
