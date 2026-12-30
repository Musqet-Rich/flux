import type { Attachment } from '@flux/protocol';

import type { Attachments } from '../attachments/attachments.ts';
import { quotedName } from './quoted-name.ts';

// Where the files of a message are, for an agent. The names are quoted.
export const whereFilesAre = (
  files: readonly Attachment[],
  store: Pick<Attachments, 'path'>,
): string =>
  files
    .map((file) => {
      const { name, size } = file;
      return `- ${quotedName(name)}, ${String(size)} bytes: ${store.path(file) ?? 'not here'}`;
    })
    .join('\n');
