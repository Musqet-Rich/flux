// What ends a line, shows a text turned round or not at all, or is only space.
const odd = /[\s\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu;
const longest = 80;

// The title of a session, for an agent, with this before it. Whoever wrote it, it stays on its line and
// inside its quotes. Nothing if nothing is left of it.
export const quotedTitle = (title: string | undefined, before = ', '): string => {
  const plain = (title ?? '').replaceAll(odd, ' ').replaceAll('"', "'").trim();
  return plain === '' ? '' : `${before}"${Array.from(plain).slice(0, longest).join('').trim()}"`;
};
