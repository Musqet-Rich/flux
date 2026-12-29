// Of one of the two texts of a tool call, in bytes. An agent may be shown a whole video.
const longest = 262_144;

const isInside = (bytes: Buffer, at: number): boolean => ((bytes[at] ?? 0) & 0xc0) === 0x80;

// The next place at or after this one, or before it, where no character is cut in two.
const placeFrom = (bytes: Buffer, at: number, step: 1 | -1): number =>
  isInside(bytes, at) ? placeFrom(bytes, at + step, step) : at;

// Its beginning and its end if it is too long, as an end often says how it went, and between them
// how much is left out.
const cut = (text: string, most = longest): Buffer => {
  const bytes = Buffer.from(text);
  if (bytes.length <= most) return bytes;
  const start = placeFrom(bytes, Math.floor(most / 2), -1);
  const end = placeFrom(bytes, bytes.length - Math.floor(most / 2), 1);
  const said = `\n[Flux left out ${String(end - start)} bytes here]\n`;
  return Buffer.concat([bytes.subarray(0, start), Buffer.from(said), bytes.subarray(end)]);
};

const written = (value: unknown): string =>
  typeof value === 'string' ? value : (JSON.stringify(value) ?? '');

// What a tool was called with, as a person can read it: a line `name: value` for each field.
const ofInput = (input: unknown): string =>
  typeof input === 'object' && input !== null && !Array.isArray(input)
    ? Object.entries(input)
        .map(([name, value]) => `${name}: ${written(value)}`)
        .join('\n')
    : written(input);

const between = Buffer.from('\n\n');

// What went in and then what came out.
const join = (input: Uint8Array, output: Uint8Array): Buffer =>
  input.length === 0 || output.length === 0
    ? Buffer.concat([input, output])
    : Buffer.concat([input, between, output]);

export const detailText = { cut, ofInput, join };
