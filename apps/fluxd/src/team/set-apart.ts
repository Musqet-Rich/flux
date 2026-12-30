// All that ends a line somewhere.
const lineEnd = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/u;
// Signs that turn the writing round, also of what stands beside it.
const turning = /[\u202A-\u202E\u2066-\u2069]/gu;

// What a session wrote, so that no line of it can be taken for one of Flux: each one begins with a mark
// that no line of Flux has.
export const setApart = (text: string): string =>
  text
    .replaceAll(turning, '')
    .split(lineEnd)
    .map((line) => `> ${line}`)
    .join('\n');
