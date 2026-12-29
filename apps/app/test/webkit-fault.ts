// What WebKit gives back of a value it was given to keep: nothing at all if an X25519 key is anywhere
// in it, and else the value (seen in the WebKit of macOS 26.7). Not a test itself.
const holdsKey = (value: unknown): boolean => {
  if (value instanceof CryptoKey) return value.algorithm.name === 'X25519';
  return (
    typeof value === 'object' && value !== null && Object.values(value).some((one) => holdsKey(one))
  );
};

export const webkitFault = (value: unknown): unknown => (holdsKey(value) ? null : value);
