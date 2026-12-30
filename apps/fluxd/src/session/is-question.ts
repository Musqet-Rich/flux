// Whether the last words of an agent ask something. Only where no report says it (4-session-life, 2.2).
export const isQuestion = (text: string): boolean => /[?？]["'”’)\]*_`]*$/u.test(text.trimEnd());
