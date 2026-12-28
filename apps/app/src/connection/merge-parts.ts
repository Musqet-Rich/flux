const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isList = (value: unknown): value is unknown[] => Array.isArray(value);

// A large answer comes in parts, each of the shape of the whole (2-messages-versions, 2.3). Lists
// go on where the last part stopped, and of anything else the last part has the final word.
export const mergeParts = (parts: readonly unknown[]): unknown => {
  const [first] = parts;
  if (parts.length === 1) return first;
  if (!parts.every((part) => isRecord(part))) return undefined;
  const whole = new Map<string, unknown>();
  for (const [name, value] of parts.flatMap((part) => Object.entries(part))) {
    const before = whole.get(name);
    whole.set(name, isList(before) && isList(value) ? [...before, ...value] : value);
  }
  return Object.fromEntries(whole);
};
