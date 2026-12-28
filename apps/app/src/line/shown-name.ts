// A name that a member gave itself, for the screen (3-security, 2.4). The same rule as in fluxd's
// `shown-name.ts`: line breaks, marks that turn the writing round and characters that cannot be
// seen are left out. Nothing if none of it can be shown: then the id is.
//
// It can still be any words, or six digits. So never show it close to the digits of pairing.

const breaks = /[\s\p{Cc}\p{Zl}\p{Zp}]+/gu;
// Of `\p{C}` all but what is not assigned: that may be an emoji newer than this program.
// The last is a braille sign without a dot.
const unseen = /[\p{Cf}\p{Cs}\p{Co}\p{Default_Ignorable_Code_Point}\u2800]/gu;
// More marks on one letter than any writing needs grow over the lines around it.
const piled = /(\p{M}{4})\p{M}+/gu;

export const shownName = (name: string | undefined): string | undefined => {
  const shown = name?.replaceAll(unseen, '').replaceAll(piled, '$1').replaceAll(breaks, ' ').trim();
  return shown === '' ? undefined : shown;
};
