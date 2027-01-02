// What can end a line, move the cursor, turn the writing round or not be seen at all. The classes are those of
// `shown-name.ts`.
const odd = /[\p{Cc}\p{Zl}\p{Zp}\p{Cf}\p{Cs}\p{Co}\p{Default_Ignorable_Code_Point}\u2800]/gu;

const byNumber = (sign: string): string =>
  String.raw`\u{${(sign.codePointAt(0) ?? 0).toString(16)}}`;

// A text with each of them shown by its number.
const shown = (text: string): string => text.replaceAll(odd, (sign) => byNumber(sign));

export const oddSigns = { shown, byNumber } as const;
