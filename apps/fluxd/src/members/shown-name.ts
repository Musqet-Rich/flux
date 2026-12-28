// A name that a member gave itself, for a screen or a terminal (3-security, 2.4). Whoever wrote it
// may want it to look like something else: line breaks and codes that move the cursor, marks that
// turn the writing round, and characters that cannot be seen are left out. The record keeps the
// name as it came. Nothing if none of it can be shown: then the id is.

const breaks = /[\s\p{Cc}\p{Zl}\p{Zp}]+/gu;
// Of `\p{C}` all but what is not assigned: that may be an emoji newer than this program.
const unseen = /[\p{Cf}\p{Cs}\p{Co}\p{Default_Ignorable_Code_Point}]/gu;

export const shownName = (name: string | undefined): string | undefined => {
  const shown = name?.replaceAll(unseen, '').replaceAll(breaks, ' ').trim();
  return shown === '' ? undefined : shown;
};
