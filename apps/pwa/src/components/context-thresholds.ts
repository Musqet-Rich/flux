// The context thresholds as the settings form edits them (ADR 0042 § 20, ADR 0063 § 6.5): in
// thousands of tokens on screen, in tokens on the wire, and the box's own rule checked before
// Save, so a refusal never has to come back as `bad_params`. High is at least 50k; red is at
// least 120k and above high; the mark that stops tool calls is above high, and not tied to red.
// The box's defaults stand in for a value a box has not sent.

const defaults = { high: 150_000, red: 300_000, deny: 200_000 } as const;
const minimum = { high: 50_000, red: 120_000 } as const;

const toThousands = (tokens: number): number => Math.round(tokens / 1000);

// Whole thousands only: the box takes any whole number of tokens, but a field in k reads best
// round, and an empty or partly typed field is not a number at all.
const fromThousands = (value: string): number | null => {
  const k = Number(value);
  return value.trim() === '' || !Number.isInteger(k) || k <= 0 ? null : k * 1000;
};

// Why the marks cannot be saved, or null when they can. `deny` is undefined for a box that does
// not take it, and then not judged.
const problem = (high: number | null, red: number | null, deny?: number | null): string | null => {
  if (high === null || red === null) return 'Enter both thresholds in thousands of tokens.';
  if (high < minimum.high) return 'Amber must be at least 50k.';
  if (red < minimum.red) return 'Red must be at least 120k.';
  if (red <= high) return 'Red must be above amber.';
  if (deny === null) return 'Enter where tools stop in thousands of tokens.';
  if (deny !== undefined && deny <= high) return 'Stop tools must be above amber.';
  return null;
};

export const contextThresholds: {
  defaults: typeof defaults;
  minimum: typeof minimum;
  toThousands: typeof toThousands;
  fromThousands: typeof fromThousands;
  problem: typeof problem;
} = { defaults, minimum, toThousands, fromThousands, problem };
