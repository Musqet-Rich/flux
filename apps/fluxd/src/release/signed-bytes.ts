// What a signature of a release is made over: these words, a zero byte, and the manifest as it is.
// The words say what the signature is for, so it counts for nothing else. V2 has
// the same keys and signs the manifest alone, which begins with `{` and so never with these words
// (ADR 0069). They never change.
const words = new TextEncoder().encode('flux-v3 release\0');

export const signedBytes = (manifest: Uint8Array): Uint8Array => {
  const bytes = new Uint8Array(words.length + manifest.length);
  bytes.set(words);
  bytes.set(manifest, words.length);
  return bytes;
};
