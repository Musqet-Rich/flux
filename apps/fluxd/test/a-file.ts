import type { Attachment } from '@flux/protocol';
import { attachmentLimits } from '@flux/protocol';
import { readFileSync } from 'node:fs';

import type { Attachments } from '../src/attachments/attachments.ts';

export interface AFile {
  // As a message names it.
  readonly named: Attachment;
  readonly bytes: Buffer;
}

// With an id of its own.
export const aFile = (bytes: Buffer | string, name = 'notes.txt'): AFile => ({
  named: { id: crypto.randomUUID(), name, size: Buffer.byteLength(bytes) },
  bytes: Buffer.from(bytes),
});

type Put = Parameters<Attachments['put']>[1];

export const partOf = (
  { named: { id, size }, bytes }: AFile,
  from = 0,
  to = from + attachmentLimits.part,
): Put => ({ id, size, from, data: bytes.subarray(from, to).toString('base64url') });

// All of it, one part after the other, as an app sends it.
export const putFile = (attachments: Pick<Attachments, 'put'>, file: AFile, by = 'app'): void => {
  for (let from = 0; from === 0 || from < file.bytes.length; from += attachmentLimits.part) {
    const taken = attachments.put(by, partOf(file, from));
    if ('error' in taken) throw new TypeError(taken.error.code);
  }
};

// Where it is, for one that is here whole.
export const pathOf = (attachments: Pick<Attachments, 'path'>, { named }: AFile): string => {
  const path = attachments.path(named);
  if (path === undefined) throw new TypeError('it is not here');
  return path;
};

export const textOf = (attachments: Pick<Attachments, 'path'>, file: AFile): string =>
  readFileSync(pathOf(attachments, file), 'utf8');
