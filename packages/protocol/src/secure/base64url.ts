// Bytes as text that is safe in a URL, without padding (RFC 4648, section 5). `atob` and `btoa`
// do the work: `Uint8Array.fromBase64` is not in Node 24. For keys, proofs and other short things.

const encode = (data: Uint8Array<ArrayBuffer>): string =>
  btoa(String.fromCodePoint(...data))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

// Only for text that a guard of `ids` let through. `atob` throws on a sign it does not know.
const decode = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (char) =>
    Number(char.codePointAt(0)),
  );

export const base64url: { encode: typeof encode; decode: typeof decode } = { encode, decode };
