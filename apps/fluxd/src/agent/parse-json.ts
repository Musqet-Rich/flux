// Undefined for anything that is not JSON. JSON has no undefined of its own.
export const parseJson = (text: string): unknown => {
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    return undefined;
  }
};
