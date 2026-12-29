const longest = 80;

// The title of a session that begins with this message: its first words.
export const titleOf = (text: string): string => {
  const words = text.trim().split(/\s+/u).slice(0, 6).join(' ');
  if (words.length <= longest) return words;
  // Not in the middle of a letter that takes two places.
  return words.slice(0, longest).replace(/[\uD800-\uDBFF]$/u, '');
};
