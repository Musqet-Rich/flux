import type { SoFar } from '../files/file-so-far.ts';

export interface ToolPart {
  // `both`: its box does not say where the one ends and the other begins.
  of: 'given' | 'gave' | 'both';
  text: string;
}

// The empty line between the two.
const between = 2;

// What a tool was given and what it gave back, as far as it is here. A part of which nothing has come yet is
// left out, and one that is empty for good has no text.
export const splitToolText = ({ parts, has, size, given }: SoFar): readonly ToolPart[] => {
  const bytes = new Uint8Array(has);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  // `stream`: the last letter may be here only in part.
  const textOf = (from: number, to: number): string =>
    new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes.subarray(from, to), {
      stream: true,
    });
  const gave = size - (given ?? 0);
  // Less than the empty line behind what went in makes no sense either, and nothing is left unsaid.
  const isOdd = given === undefined || gave < 0 || (given > 0 && gave > 0 && gave <= between);
  if (isOdd) return [{ of: 'both', text: textOf(0, has) }];
  const start = given === 0 ? 0 : given + between;
  return [
    ...(given === 0 ? [] : [{ of: 'given' as const, text: textOf(0, given) }]),
    ...(size > given && has <= start ? [] : [{ of: 'gave' as const, text: textOf(start, has) }]),
  ];
};
