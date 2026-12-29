// JSON leaves these as they are, though some of them end a line, and others show a text turned round.
const hidden = /[\u007F-\u009F\p{Zl}\p{Zp}\p{Bidi_Control}]/gu;

// The name of a file, which is what somebody typed: it cannot end the line and begin another one.
export const quotedName = (name: string): string =>
  JSON.stringify(name).replaceAll(
    hidden,
    (one) => `\\u${(one.codePointAt(0) ?? 0).toString(16).padStart(4, '0')}`,
  );
