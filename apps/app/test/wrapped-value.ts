// What a build for trials kept in a browser that loses keys: the private key encrypted, by a key that
// the browser does give back. Not a test itself.
import type { KeyPair } from '@flux/protocol';
import { keyPair } from '@flux/protocol';

import { add, person } from './scripted-box.ts';

export interface WrappedValue {
  pair: KeyPair;
  // As it was kept, with a record beside it.
  value: { pair: object };
}

export const wrappedValue = async (): Promise<WrappedValue> => {
  const [box, made, key] = await Promise.all([
    person(),
    keyPair.make({ copyable: true }),
    crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']),
  ]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = { name: 'AES-GCM', iv };
  const bytes = await crypto.subtle.wrapKey('pkcs8', made.privateKey, key, cipher);
  const { publicKey } = made;
  const uses = ['deriveBits'] as const;
  const privateKey = await crypto.subtle.unwrapKey(
    'pkcs8',
    bytes,
    key,
    cipher,
    'X25519',
    false,
    uses,
  );
  return {
    pair: { publicKey, privateKey },
    value: {
      pair: { publicKey, wrapped: { key, iv, bytes } },
      relay: 'https://relay.invalid',
      box: { id: box.id, key: box.pair.publicKey },
      records: [{ text: add(box, 'full', box), by: [box.id] }],
      turns: [box.id],
      removedBy: [],
    } as { pair: object },
  };
};
