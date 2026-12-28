// A variable's value as Claude would use it, or undefined for none. In a settings file it can be
// a number or a yes or no as well.
export const settingsText = (value: unknown): string | undefined => {
  const set = typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
  return set && value !== '' ? String(value) : undefined;
};
