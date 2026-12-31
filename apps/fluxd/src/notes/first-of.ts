// The first part of a text that is too long: whole lines of it, if one ends in the second half of what
// fits. Never half a character.
export const firstOf = (text: string, most: number): string => {
  const part = text.slice(0, most).replace(/[\uD800-\uDBFF]$/u, '');
  const end = part.lastIndexOf('\n');
  return end * 2 > part.length ? part.slice(0, end) : part;
};
