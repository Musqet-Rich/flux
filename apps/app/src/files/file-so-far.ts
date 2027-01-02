import type { Requests } from '@flux/protocol';

import { AskError } from '../connection/ask-error.ts';
import { bytesOf } from '../connection/bytes-of.ts';

type Part = Requests['files.read']['result'] & Pick<SoFar, 'given'>;

// Asks for the part from this byte on.
export type ReadPart = (from: number) => Promise<Part>;

// What is here of a file, from its first byte on.
export interface SoFar {
  parts: readonly Uint8Array<ArrayBuffer>[];
  has: number;
  size: number;
  version: string;
  // Of what a tool did: how much of it, from the first byte on, is what it was given.
  given?: number | undefined;
}

// How often one that changes on the way is started again.
const restarts = 3;

const isStill = (file: SoFar, { size, version }: Pick<SoFar, 'size' | 'version'>): boolean =>
  file.size === size && file.version === version;

const senseless = (text: string): AskError => AskError.own('bad_answer', text);

const start = async (read: ReadPart): Promise<SoFar> => {
  const { data, size, version, given } = await read(0);
  const part = bytesOf(data);
  if (part.length > size) throw senseless('a file is larger than it says');
  if (part.length === 0 && size > 0) throw senseless('a file ended before its end');
  return { parts: [part], has: part.length, size, version, ...(given !== undefined && { given }) };
};

// With one part more. Nothing if it is another file by now.
const more = async (read: ReadPart, file: SoFar): Promise<SoFar | undefined> => {
  if (file.has === file.size) return file;
  const answer = await read(file.has);
  if (!isStill(file, answer)) return undefined;
  const part = bytesOf(answer.data);
  const has = file.has + part.length;
  if (has > file.size) throw senseless('a file is larger than it says');
  if (part.length === 0) throw senseless('a file ended before its end');
  return { ...file, parts: [...file.parts, part], has };
};

// All of it. One that has changed on the way is read anew.
const all = async (read: ReadPart, file: SoFar, left = restarts): Promise<SoFar> => {
  if (file.has === file.size) return file;
  const next = await more(read, file);
  if (next !== undefined) return all(read, next, left);
  if (left === 0) throw senseless('a file keeps changing');
  return all(read, await start(read), left - 1);
};

// Whether its box still has it as it is here. Nothing of it is sent for that.
const isSame = async (read: ReadPart, file: SoFar): Promise<boolean> =>
  isStill(file, await read(file.size));

export const fileSoFar: {
  start: typeof start;
  more: typeof more;
  all: typeof all;
  isSame: typeof isSame;
  isStill: typeof isStill;
} = { start, more, all, isSame, isStill };
