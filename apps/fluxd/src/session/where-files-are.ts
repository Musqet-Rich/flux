import type { Attachment } from '@flux/protocol';

import type { Attachments } from '../attachments/attachments.ts';

// JSON leaves these as they are, though some of them end a line, and others show a text turned round.
const hidden = /[\u007F-\u009F\p{Zl}\p{Zp}\p{Bidi_Control}]/gu;
const quoted = (name: string): string =>
  JSON.stringify(name).replaceAll(
    hidden,
    (one) => `\\u${(one.codePointAt(0) ?? 0).toString(16).padStart(4, '0')}`,
  );

// Where the files of a message are, for an agent. A name is what somebody typed, so it is quoted: it
// cannot end the line and begin another one.
export const whereFilesAre = (
  files: readonly Attachment[],
  store: Pick<Attachments, 'path'>,
): string =>
  files
    .map((file) => {
      const { name, size } = file;
      return `- ${quoted(name)}, ${String(size)} bytes: ${store.path(file) ?? 'not here'}`;
    })
    .join('\n');
