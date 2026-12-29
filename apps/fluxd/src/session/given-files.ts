import type { Message } from '@flux/protocol';
import { readFileSync } from 'node:fs';

import type { AgentMessage, PicturesTaken, ShownPicture } from '../agent/agent.ts';
import type { Attachments } from '../attachments/attachments.ts';
import { type FileKind, kindOfFile } from '../attachments/kind-of-file.ts';
import { FileGoneError } from './file-gone-error.ts';
import { quotedName } from './quoted-name.ts';
import { whereFilesAre } from './where-files-are.ts';

export interface GivenFiles {
  // What the agent is told: the words of the message, and where its files are.
  readonly text: string;
  readonly pictures: NonNullable<AgentMessage['pictures']>;
  // For the person, if a picture is not shown to the agent.
  readonly note?: string;
}

interface Opened {
  readonly name: string;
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
  if (!('width' in kind))
    return `the agent does not take ${names[kind.kind] ?? 'pictures of that kind'}`;
  if (!taken.kinds.includes(kind.kind)) return 'the agent does not take pictures of that kind';
  if (!kind.isWhole || Math.min(kind.width, kind.height) === 0) return 'damaged';
  if (Math.max(kind.width, kind.height) > taken.side) {
    return `Flux shows the agent pictures of up to ${String(taken.side)} pixels a side, and gives it larger ones as files`;
  }
  if (bytes.length > taken.bytes) return 'too many bytes for one picture';
  return bytes.length > room ? 'too many bytes for the pictures of one message' : undefined;
};

const isPicture = ({ kind: { kind } }: Opened): boolean => kind !== 'pdf' && kind !== 'other';

const open = (name: string, path: string | undefined): Opened => {
  try {
    const bytes = readFileSync(path ?? '');
    return { name, bytes, kind: kindOfFile(bytes) };
  } catch {
    // What the system says of it has its path in it.
    throw new FileGoneError();
  }
};

// So much of a name is enough to tell the pictures of a message apart.
const longestName = 60;
const shortName = (name: string): string => {
  const letters = Array.from(name);
  return quotedName(
    letters.length > longestName ? `${letters.slice(0, longestName).join('')}…` : name,
  );
};

// For the person: which pictures the agent was not shown, by the reason.
const noteOf = (notShown: ReadonlyMap<string, readonly string[]>): string => {
  const each = [...notShown].map(([reason, some]) => `${some.join(', ')} (${reason})`);
  return `The agent was given some pictures of your message only as files, and may be able to open them: ${each.join('; ')}.`;
};

// A message as an agent is given it (2-messages-versions, 2.4). It is told of every file and where it
// is, so that it can open it with its own tools, and is shown the pictures that it takes.
export const givenFiles = (
  { text, attachments }: Message,
  store: Pick<Attachments, 'path'>,
  taken: PicturesTaken | undefined,
): GivenFiles => {
  const files = (attachments ?? []).map((file) => open(file.name, store.path(file)));
  if (files.length === 0) return { text, pictures: [] };
  const pictures: ShownPicture[] = [];
  const notShown = new Map<string, string[]>();
  let room = taken?.together ?? 0;
  for (const one of taken ? files.filter((file) => isPicture(file)) : []) {
    const reason = taken && whyNot(one, taken, room);
    if (reason === undefined) {
      pictures.push({ kind: one.kind.kind, bytes: one.bytes });
      room -= one.bytes.length;
    } else notShown.set(reason, [...(notShown.get(reason) ?? []), shortName(one.name)]);
  }
  const told = `These files came with this message:\n${whereFilesAre(attachments ?? [], store)}`;
  return {
    text: text === '' ? told : `${text}\n\n${told}`,
    pictures,
    ...(notShown.size > 0 && { note: noteOf(notShown) }),
  };
};
