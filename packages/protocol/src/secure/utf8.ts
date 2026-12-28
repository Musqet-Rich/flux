const encoder = new TextEncoder();
// Strict: by default a decoder drops a leading mark and replaces bad bytes, so that two boxes could
// read the same bytes as different texts.
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

const encode = (text: string): Uint8Array<ArrayBuffer> => encoder.encode(text);

// Nothing if the bytes are no UTF-8 text.
const decode = (data: Uint8Array<ArrayBuffer>): string | undefined => {
  try {
    return decoder.decode(data);
  } catch {
    return undefined;
  }
};

export const utf8: { encode: typeof encode; decode: typeof decode } = { encode, decode };
