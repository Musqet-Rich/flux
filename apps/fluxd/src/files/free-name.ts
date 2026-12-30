import { isLookedInto } from '../repos/is-looked-into.ts';

// In bytes. Disks take 255, and there has to be room for a number.
const longest = 230;

// What would spoil the line that a name stands in, or turn the writing of the rest round.
const isOdd = /[\p{Cc}\p{Zl}\p{Zp}/\u202A-\u202E\u2066-\u2069]/gu;
const ending = /(?<=.)(?:\.tar)?\.[^.\s]{1,16}$/u;

const cut = (text: string, most: number): string =>
  Buffer.byteLength(text) <= most ? text : cut(text.replace(/.$/su, ''), most);

// What a file of this name is called in the shared folder at the first, second or later try: "a.pdf",
// "a 2.pdf". One with a dot in front would be hidden there.
export const freeName = (given: string, turn: number): string => {
  const plain = given.replaceAll(isOdd, '_').replace(/^[\s.]+/u, '');
  const end = ending.exec(plain)?.[0] ?? '';
  const start = cut(plain.slice(0, plain.length - end.length), longest - Buffer.byteLength(end));
  const name = `${start}${turn === 1 ? '' : ` ${String(turn)}`}${end}`.trimStart();
  if (start.trim() === '' && end === '') return freeName('file', turn);
  return isLookedInto(name) ? name : `${name}_`;
};
