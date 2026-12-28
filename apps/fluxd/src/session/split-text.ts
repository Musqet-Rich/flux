// Well below what an entry may hold (1-log, 2.2), as the fields around the text need room too.
const most = 200_000;

const sizeOf = (text: string): number => Buffer.byteLength(JSON.stringify(text));

const isHalf = (text: string, at: number): boolean => /[\uD800-\uDBFF]/u.test(text.charAt(at - 1));

// An answer that is too long for one entry, in as many as it takes. Nothing is lost, and no
// character is cut in two.
export const splitText = (text: string, max = most): string[] => {
  if (text.length <= 1 || sizeOf(text) <= max) return [text];
  const middle = Math.floor(text.length / 2);
  const at = middle > 1 && isHalf(text, middle) ? middle - 1 : middle;
  return [...splitText(text.slice(0, at), max), ...splitText(text.slice(at), max)];
};
