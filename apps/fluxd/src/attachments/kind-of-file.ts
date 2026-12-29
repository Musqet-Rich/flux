// What a file is, by its content only: its name and `mime` are what somebody says of it.

export type PictureKind = 'png' | 'jpeg' | 'gif' | 'webp';

export type FileKind =
  | {
      readonly kind: PictureKind;
      // In pixels. 0 if that cannot be read.
      readonly width: number;
      readonly height: number;
      // Whether it has its end. A picture that was cut short can spoil all that an agent does after it.
      readonly isWhole: boolean;
    }
  | { readonly kind: 'heic' | 'avif' | 'bmp' | 'tiff' | 'pdf' | 'other' };

type Picture = Extract<FileKind, { width: number }>;

const has = (file: Buffer, at: number, letters: string): boolean =>
  file.subarray(at, at + letters.length).equals(Buffer.from(letters, 'latin1'));

const png = (file: Buffer): Omit<Picture, 'kind'> => {
  const end = file.lastIndexOf('IEND', file.length, 'latin1');
  return {
    width: file.readUInt32BE(16),
    height: file.readUInt32BE(20),
    // Its last part has a sum of 4 bytes behind its name.
    isWhole: end > 0 && end + 8 <= file.length,
  };
};

// The parts of a JPEG that say its size: C0 to CF, but for three that are something else.
const isFrame = (marker: number): boolean =>
  marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

const jpeg = (file: Buffer): Omit<Picture, 'kind'> => {
  let [width, height] = [0, 0];
  let at = 2;
  // Until the picture itself begins. A preview inside it has an end of its own, before that.
  while (file.readUInt8(at) === 0xff && file.readUInt8(at + 1) !== 0xda) {
    const marker = file.readUInt8(at + 1);
    if (isFrame(marker)) [height, width] = [file.readUInt16BE(at + 5), file.readUInt16BE(at + 7)];
    // It may be padded with any number of these.
    at += marker === 0xff ? 1 : 2 + file.readUInt16BE(at + 2);
  }
  return { width, height, isWhole: file.includes(Buffer.from([0xff, 0xd9]), at) };
};

const gif = (file: Buffer): Omit<Picture, 'kind'> => ({
  width: file.readUInt16LE(6),
  height: file.readUInt16LE(8),
  isWhole: file.at(-1) === 0x3b,
});

const webpSize = (file: Buffer): [number, number] => {
  if (has(file, 12, 'VP8X')) return [file.readUIntLE(24, 3) + 1, file.readUIntLE(27, 3) + 1];
  if (has(file, 12, 'VP8L')) {
    // Two numbers of 14 bits, one after the other.
    const bits = file.readUInt32LE(21);
    return [(bits % 0x40_00) + 1, (Math.floor(bits / 0x40_00) % 0x40_00) + 1];
  }
  return [file.readUInt16LE(26) % 0x40_00, file.readUInt16LE(28) % 0x40_00];
};

const webp = (file: Buffer): Omit<Picture, 'kind'> => {
  const [width, height] = webpSize(file);
  return { width, height, isWhole: file.length >= file.readUInt32LE(4) + 8 };
};

const pictures: Record<PictureKind, (file: Buffer) => Omit<Picture, 'kind'>> = {
  png,
  jpeg,
  gif,
  webp,
};

const heic = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'];

// What its first bytes say.
const nameOf = (file: Buffer): FileKind['kind'] => {
  if (has(file, 0, '\u0089PNG\r\n\u001A\n')) return 'png';
  if (has(file, 0, '\u00FF\u00D8\u00FF')) return 'jpeg';
  if (has(file, 0, 'GIF87a') || has(file, 0, 'GIF89a')) return 'gif';
  if (has(file, 0, 'RIFF') && has(file, 8, 'WEBP')) return 'webp';
  if (has(file, 0, '%PDF-')) return 'pdf';
  if (has(file, 0, 'II*\0') || has(file, 0, 'MM\0*')) return 'tiff';
  // The next four bytes of one are always 0, and two letters alone could begin any text.
  if (has(file, 0, 'BM') && has(file, 6, '\0\0\0\0')) return 'bmp';
  if (!has(file, 4, 'ftyp')) return 'other';
  if (has(file, 8, 'avif') || has(file, 8, 'avis')) return 'avif';
  return heic.some((brand) => has(file, 8, brand)) ? 'heic' : 'other';
};

const isPicture = (kind: FileKind['kind']): kind is PictureKind => Object.hasOwn(pictures, kind);

// The first bytes of it are enough to know its kind, and all of it to know whether it is whole.
export const kindOfFile = (file: Buffer): FileKind => {
  const kind = nameOf(file);
  if (!isPicture(kind)) return { kind };
  try {
    return { kind, ...pictures[kind](file) };
  } catch {
    // It ends before what it says of itself.
    return { kind, width: 0, height: 0, isWhole: false };
  }
};
