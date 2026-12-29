import type { Message } from '@flux/protocol';
import { readFileSync } from 'node:fs';

import type { AgentMessage, PicturesTaken, ShownPicture } from '../agent/agent.ts';
import type { Attachments } from '../attachments/attachments.ts';
import { type FileKind, kindOfFile } from '../attachments/kind-of-file.ts';
import { FileGoneError } from './file-gone-error.ts';
import { whereFilesAre } from './where-files-are.ts';

export interface GivenFiles {
  // What the agent is told: the words of the message, and where its files are.
  readonly text: string;
  readonly pictures: NonNullable<AgentMessage['pictures']>;
  // For the person, if a picture is not shown to the agent.
  readonly note?: string;
}

interface Opened {
  readonly bytes: Buffer;
  readonly kind: FileKind;
}

const names: Partial<Record<string, string>> = {
  heic: 'HEIC',
  avif: 'AVIF',
  bmp: 'BMP',
  tiff: 'TIFF',
};

// Why it cannot be shown, or nothing.
const whyNot = (
  { kind, bytes }: Opened,
  taken: PicturesTaken,
  room: number,
): string | undefined => {
  if (!('width' in kind)) return `it does not take ${names[kind.kind] ?? 'pictures of that kind'}`;
  if (!taken.kinds.includes(kind.kind)) return 'it does not take pictures of that kind';
  const side = Math.max(kind.width, kind.height);
  if (!kind.isWhole || Math.min(kind.width, kind.height) === 0) return 'the picture is damaged';
  if (side > taken.side) {
    return `it takes pictures of at most ${String(taken.side)} pixels a side, and this one has ${String(side)}`;
  }
  if (bytes.length > taken.bytes) return 'the picture is too large';
  return bytes.length > room ? 'there are too many pictures in one message' : undefined;
};

const isPicture = ({ kind: { kind } }: Opened): boolean => kind !== 'pdf' && kind !== 'other';

const open = (path: string | undefined): Opened => {
  try {
    const bytes = readFileSync(path ?? '');
    return { bytes, kind: kindOfFile(bytes) };
  } catch {
    // What the system says of it has its path in it.
    throw new FileGoneError();
  }
};

// A message as an agent is given it (2-messages-versions, 2.4). It is told of every file and where it
// is, so that it can open it with its own tools, and is shown the pictures that it takes.
export const givenFiles = (
  { text, attachments }: Message,
  store: Pick<Attachments, 'path'>,
  taken: PicturesTaken | undefined,
): GivenFiles => {
  const files = (attachments ?? []).map((file) => open(store.path(file)));
  if (files.length === 0) return { text, pictures: [] };
  const pictures: ShownPicture[] = [];
  const reasons = new Set<string>();
  let room = taken?.together ?? 0;
  for (const one of taken ? files.filter((file) => isPicture(file)) : []) {
    const reason = taken && whyNot(one, taken, room);
    if (reason === undefined) {
      pictures.push({ kind: one.kind.kind, bytes: one.bytes });
      room -= one.bytes.length;
    } else reasons.add(reason);
  }
  const told = `These files came with this message:\n${whereFilesAre(attachments ?? [], store)}`;
  return {
    text: text === '' ? told : `${text}\n\n${told}`,
    pictures,
    ...(reasons.size > 0 && {
      note: `The agent was not shown every picture of your message, as ${[...reasons].join(', and ')}. It has them as files, and may be able to open them.`,
    }),
  };
};
