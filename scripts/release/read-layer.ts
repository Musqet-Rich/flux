import { BuildError } from '../build-error.ts';

export interface LayerEntry {
  readonly name: string;
  readonly isFolder: boolean;
  readonly mode: number;
  readonly user: number;
  readonly group: number;
  readonly bytes: Uint8Array;
}

const blockSize = 512;

// What stands in a field up to its first zero byte.
const textIn = (block: Buffer, from: number, length: number): string => {
  const field = block.subarray(from, from + length);
  const end = field.indexOf(0);
  return field.toString('utf8', 0, end === -1 ? length : end);
};

const numberIn = (block: Buffer, from: number, length: number): number => {
  const text = textIn(block, from, length).trim();
  if (!/^[0-7]+$/u.test(text)) throw new BuildError('A layer has a number that cannot be read.');
  return Number.parseInt(text, 8);
};

const octal = (value: number, length: number): string =>
  `${value.toString(8).padStart(length - 1, '0')}\0`;

// The header that Docker writes for this entry. All that is not named here is zero.
const headerOf = ({ name, isFolder, mode, user, group, bytes }: LayerEntry, time: number) => {
  const header = Buffer.alloc(blockSize);
  header.write(name, 0, 100);
  header.write(octal(mode, 8) + octal(user, 8) + octal(group, 8), 100);
  header.write(octal(bytes.length, 12) + octal(time, 12), 124);
  // The sum is taken with spaces in its own place.
  header.write(`        ${isFolder ? '5' : '0'}`, 148);
  header.write('ustar\u000000', 257);
  header.write(octal(0, 8) + octal(0, 8), 329);
  const sum = header.reduce((all, byte) => all + byte, 0);
  header.write(`${octal(sum, 7)} `, 148);
  return header;
};

const entryAt = (tar: Buffer, at: number): LayerEntry => {
  const block = tar.subarray(at, at + blockSize);
  if (block.length < blockSize || block.toString('latin1', 257, 265) !== 'ustar\u000000') {
    throw new BuildError('A layer is not a plain tar file.');
  }
  const name = textIn(block, 0, 100);
  const type = block.toString('latin1', 156, 157);
  if (type !== '0' && type !== '5') {
    throw new BuildError(`${name} in a layer is neither a file nor a folder.`);
  }
  const isFolder = type === '5';
  const size = numberIn(block, 124, 12);
  // Docker takes a folder to have none, and what follows it for the next entries.
  if (isFolder && size !== 0) throw new BuildError(`${name} in a layer is a folder with a size.`);
  const bytes = tar.subarray(at + blockSize, at + blockSize + size);
  if (bytes.length !== size) throw new BuildError(`${name} in a layer is cut off.`);
  const entry = {
    name,
    isFolder,
    mode: numberIn(block, 100, 8),
    user: numberIn(block, 108, 8),
    group: numberIn(block, 116, 8),
    bytes,
  };
  if (!headerOf(entry, numberIn(block, 136, 12)).equals(block)) {
    throw new BuildError(`${name} in a layer is not written as Docker writes it.`);
  }
  return entry;
};

// What the tar file of a layer has in it, in its order. It takes only plain files and folders, only
// in the bytes that Docker writes for them, and steps over nothing: whatever another reader could
// take in another way is refused.
export const readLayer = (bytes: Uint8Array): LayerEntry[] => {
  const tar = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries: LayerEntry[] = [];
  let at = 0;
  while (at < tar.length && tar[at] !== 0) {
    const entry = entryAt(tar, at);
    entries.push(entry);
    const end = at + blockSize + entry.bytes.length;
    at = Math.ceil(end / blockSize) * blockSize;
    if (tar.subarray(end, at).some((byte) => byte !== 0)) {
      throw new BuildError(`${entry.name} in a layer goes on after its end.`);
    }
  }
  if (tar.subarray(at).some((byte) => byte !== 0)) {
    throw new BuildError('A layer goes on after its end.');
  }
  if (tar.length - at !== 2 * blockSize) {
    throw new BuildError('A layer does not end as Docker ends it.');
  }
  return entries;
};
