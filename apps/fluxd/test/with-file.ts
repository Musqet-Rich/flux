import type { Message } from '@flux/protocol';

import type { AFile } from './a-file.ts';

export const withFile = (text: string, ...files: AFile[]): Message => ({
  text,
  attachments: files.map(({ named }) => named),
});
