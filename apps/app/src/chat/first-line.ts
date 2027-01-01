// As fluxd has it, or a text would be longer here than where its lines are told apart.
const lineEnd = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/u;

export const firstLine = (text: string): string => text.trim().split(lineEnd, 1)[0] ?? '';
