// A path as one word of a line that a person copies into a shell.
export const quoted = (path: string): string => `'${path.replaceAll("'", String.raw`'\''`)}'`;
