import { fitPicture } from './fit-picture.ts';
import { isAnimated } from './is-animated.ts';
import { pictureKind } from './picture-kind.ts';

export interface Prepared {
  name: string;
  blob: Blob;
  // A picture that this browser cannot read, and so could take nothing out of.
  isAsItWas?: boolean;
  // One that moves, and would stand still if it were drawn anew. Not of a GIF, as no camera makes one.
  isMoving?: boolean;
}

// Room for a new ending is left of what the protocol takes.
const longestName = 295;
// So much of a picture tells what it is and whether it moves.
const startSize = 65_536;

const looksLikePicture = ({ name, type }: File): boolean =>
  /^image\/(?!svg)/u.test(type) || /\.(?:jpe?g|png|webp|gif|hei[cf]|avif|bmp|tiff?)$/iu.test(name);

const endings: ReadonlyMap<string, string> = new Map([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
]);

// Its ending says what it is by now.
const renamed = (name: string, type: string): string => {
  const ending = endings.get(type) ?? '';
  const isRight = type === 'image/jpeg' ? /\.jpe?g$/iu.test(name) : /\.png$/iu.test(name);
  return isRight ? name : `${name.replace(/\.[^.]*$/u, '')}${ending}`;
};

// A file as it is sent. A picture that moves stays as it is, or it would stand still.
export const prepareFile = async (file: File): Promise<Prepared> => {
  const name = file.name === '' ? 'file' : file.name.slice(0, longestName);
  if (!looksLikePicture(file)) return { name, blob: file };
  const start = new Uint8Array(await file.slice(0, startSize).arrayBuffer());
  const kind = pictureKind(start);
  if (kind === 'image/gif') return { name, blob: file };
  if (isAnimated(start)) return { name, blob: file, isMoving: true };
  const fitted = await fitPicture(file, kind === 'image/png');
  if (!fitted) return { name, blob: file, isAsItWas: true };
  return { name: renamed(name, fitted.type), blob: fitted };
};
