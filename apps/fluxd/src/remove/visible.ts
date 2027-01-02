import { oddSigns } from './odd-signs.ts';

// A name or a path for the terminal. An agent may have given it, and the person decides by what they read. So
// whatever could make it look like something else is shown by its number, and not left out. So are spaces in a
// row: with enough of them the rest of the name would stand at the start of the next line, as if it were ours.
export const visible = (name: string): string =>
  oddSigns
    .shown(name)
    .replaceAll(/\p{Zs}(?=\p{Zs})|(?<=\p{Zs})\p{Zs}/gu, (space) => oddSigns.byNumber(space));
