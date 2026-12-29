export const countOf = (many: number, one: string): string =>
  `${String(many)} ${one}${many === 1 ? '' : 's'}`;
