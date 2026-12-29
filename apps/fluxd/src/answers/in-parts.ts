// Bytes of one part of an answer, as JSON (2-messages-versions, 2.4). One item may be larger, as an
// entry is never cut: at most twice as large, which still fits into a frame.
const partSize = 262_144;

// A list in parts, in its order. There is always one, empty or not.
export const inParts = <T>(items: readonly T[]): T[][] => {
  const parts: T[][] = [[]];
  let left = partSize;
  for (const item of items) {
    const size = Buffer.byteLength(JSON.stringify(item)) + 1;
    if (size > left && parts.at(-1)?.length !== 0) {
      parts.push([]);
      left = partSize;
    }
    parts.at(-1)?.push(item);
    left -= size;
  }
  return parts;
};
