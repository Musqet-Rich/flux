export interface HkdfInput {
  secret: Uint8Array<ArrayBuffer>;
  salt: Uint8Array<ArrayBuffer>;
  // What the output is for. Two different ones give outputs that say nothing about each other.
  info: Uint8Array<ArrayBuffer>;
  length: number;
}

// HKDF-SHA-256 (RFC 5869): makes keys out of a shared secret.
export const hkdf = async (input: HkdfInput): Promise<Uint8Array<ArrayBuffer>> => {
  const { secret, salt, info, length } = input;
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  const algorithm = { name: 'HKDF', hash: 'SHA-256', salt, info };
  return new Uint8Array(await crypto.subtle.deriveBits(algorithm, key, length * 8));
};
