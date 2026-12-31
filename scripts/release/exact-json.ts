import { BuildError } from '../build-error.ts';

// Docker writes these signs so inside a text, so that they do no harm in a web page.
const written = (value: unknown, spaces: number): string =>
  JSON.stringify(value, undefined, spaces).replaceAll(
    /[<>&\u2028\u2029]/gu,
    (sign) => `\\u${sign.codePointAt(0)?.toString(16).padStart(4, '0')}`,
  );

// Reads JSON only if it is written as Docker writes it: written again, on one line or with this many
// spaces, it has to be the same bytes. So a name that is there twice is refused, of which another
// reader could take the other one, and so is any other spelling of the same.
export const exactJson = (
  bytes: Uint8Array,
  what: string,
  indents: readonly number[] = [0, 2],
): unknown => {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    const value: unknown = JSON.parse(text);
    if (indents.some((spaces) => written(value, spaces) === text)) return value;
  } catch {
    // Said below.
  }
  throw new BuildError(`${what} is not JSON as Docker writes it.`);
};
