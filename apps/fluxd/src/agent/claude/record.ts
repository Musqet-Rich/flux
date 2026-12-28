// Everything the agent process says is untrusted: a value is used only after its type was looked
// at. What is not an object reads as an empty one, so a missing field and a missing parent are
// the same case.
export const record = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? { ...value } : {};
