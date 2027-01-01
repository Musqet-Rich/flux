// The last is a braille sign without a dot.
const unseen = /[\s\p{Cc}\p{Default_Ignorable_Code_Point}\p{Bidi_Control}\u2800]/gu;

// Whether nothing of this can be seen, as with a name of nothing but blanks, joiners or marks that turn the
// writing round (4-session-life, 2.3).
export const isBlank = (text: string): boolean => text.replaceAll(unseen, '') === '';
