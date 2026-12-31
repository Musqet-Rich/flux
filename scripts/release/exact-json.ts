import { BuildError } from '../build-error.ts';

// Docker writes these signs so inside a text, so that they do no harm in a web page.
const written = (value: unknown, spaces: number): string =>
  JSON.stringify(value, undefined, spaces).replaceAll(
    /[<>&\u2028\u2029]/gu,
    (sign) => `\\u${sign.codePointAt(0)?.toString(16).padStart(4, '0')}`,
  );

// Where they part, with a little of both, so that a new way of writing can be told from a bad image.
const difference = (text: string, forms: readonly string[]): string => {
  const partsAt = (form: string): number => {
    let at = 0;
    while (at < text.length && text[at] === form[at]) at += 1;
    return at;
  };
  const [nearest = ''] = forms.toSorted((one, other) => partsAt(other) - partsAt(one));
  const at = partsAt(nearest);
  const near = (whole: string): string =>
    JSON.stringify(whole.slice(Math.max(0, at - 20), at + 40));
  return ` At sign ${at} it has ${near(text)}, and not ${near(nearest)}.`;
};

// Reads JSON only if it is written as Docker writes it: written again, on one line or with this many
// spaces, it has to be the same bytes. So a name that is there twice is refused, of which another
// reader could take the other one, and so is any other spelling of the same.
export const exactJson = (
  bytes: Uint8Array,
  what: string,
  indents: readonly number[] = [0, 2],
): unknown => {
  let where = '';
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    const value: unknown = JSON.parse(text);
    const forms = indents.map((spaces) => written(value, spaces));
    if (forms.includes(text)) return value;
    where = difference(text, forms);
  } catch {
    // Said below.
  }
  throw new BuildError(`${what} is not JSON as Docker writes it.${where}`);
};
