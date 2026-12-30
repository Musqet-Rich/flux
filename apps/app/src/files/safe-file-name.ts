// What a file system may take for something else than a part of a name, what does not show, and what
// shows a name turned round.
const unsafe = /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}/\\:*?"<>|]/gu;
const longest = 120;

// The name under which a file is saved: what somebody typed, less what could make a path of it. Its
// ending stays, however long it is.
export const safeFileName = (name: string): string => {
  const clean = name
    .replaceAll(unsafe, '_')
    .replace(/^[.\s]+/u, '')
    .replace(/[.\s]+$/u, '');
  if (clean === '') return 'file';
  if (clean.length <= longest) return clean;
  const ending = /\.[^.\s]{1,10}$/u.exec(clean)?.[0] ?? '';
  return `${clean.slice(0, longest - ending.length)}${ending}`;
};
