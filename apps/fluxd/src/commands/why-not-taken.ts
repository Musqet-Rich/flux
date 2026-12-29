import type { Message, RefusedCode } from '@flux/protocol';
import { attachmentLimits } from '@flux/protocol';

// The rest of a long message is not kept by any box yet. An agent must never be given only a part of
// what was said (1-log, 2.2).
const isWhole = ({ whole }: Message): boolean => typeof whole !== 'string';

// Whether its files are no more than a message can have, and each is in it once.
const hasRoom = ({ attachments }: Message): boolean => {
  const files = attachments ?? [];
  return (
    files.length <= attachmentLimits.files &&
    new Set(files.map(({ id }) => id)).size === files.length &&
    files.every(({ size }) => size <= attachmentLimits.file) &&
    files.reduce((sum, { size }) => sum + size, 0) <= attachmentLimits.message
  );
};

// Why this box does not take a message, if it does not. Its files may still be on their way.
export const whyNotTaken = (message: Message): RefusedCode | undefined => {
  if (!isWhole(message)) return 'unsupported';
  return hasRoom(message) ? undefined : 'not_possible';
};
