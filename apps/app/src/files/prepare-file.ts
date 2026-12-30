import { fitPicture } from './fit-picture.ts';
import { pictureKind } from './picture-kind.ts';

export interface Prepared {
  name: string;
  blob: Blob;
  // A picture that this browser cannot read, and so could take nothing out of.
  isAsItWas?: boolean;
}

// Room for a new ending is left of what the protocol takes.
const longestName = 295;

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

// A file as it is sent. A GIF stays as it is, or it would not move any more.
export const prepareFile = async (file: File): Promise<Prepared> => {
  const name = file.name === '' ? 'file' : file.name.slice(0, longestName);
  if (!looksLikePicture(file)) return { name, blob: file };
  const kind = pictureKind(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  if (kind === 'image/gif') return { name, blob: file };
  const fitted = await fitPicture(file, kind === 'image/png');
  if (!fitted) return { name, blob: file, isAsItWas: true };
  return { name: renamed(name, fitted.type), blob: fitted };
};
