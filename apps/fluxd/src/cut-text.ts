// The beginning of a text, at most so long, with no character cut in two.
export const cutText = (text: string, most: number): string =>
  text.slice(0, most).replace(/[\uD800-\uDBFF]$/u, '');
