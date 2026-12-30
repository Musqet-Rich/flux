import type { Attachment } from '@flux/protocol';
import { attachmentLimits } from '@flux/protocol';

import { sizeText } from './size-text.ts';

const { file, files, message } = attachmentLimits;

// Why a message cannot have these files, if it cannot. Said before it is sent.
export const limitsText = (
  all: readonly Pick<Attachment, 'name' | 'size'>[],
): string | undefined => {
  const large = all.find(({ size }) => size > file);
  if (large) {
    return `“${large.name}” is larger than ${sizeText(file)}, the most that a file can have. Take it out to send the message.`;
  }
  if (all.length > files) {
    return `A message can have ${String(files)} files, and this one has ${String(all.length)}. Take some out to send it.`;
  }
  return all.reduce((sum, { size }) => sum + size, 0) > message
    ? `The files of a message can have ${sizeText(message)} together, and these have more. Take some out to send it.`
    : undefined;
};
