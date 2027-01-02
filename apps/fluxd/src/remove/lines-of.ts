import { visible } from './visible.ts';

// A line above others, or nothing if there are none. `most`: how many are shown. `show`: what makes each of
// them one that a terminal shows as it is.
export const linesOf = (
  head: string,
  lines: readonly string[],
  most = Number.POSITIVE_INFINITY,
  show: (line: string) => string = visible,
): string[] =>
  lines.length === 0
    ? []
    : [
        head,
        ...lines.slice(0, most).map((line) => `  ${show(line)}`),
        ...(lines.length > most ? [`  and ${String(lines.length - most)} more`] : []),
      ];
