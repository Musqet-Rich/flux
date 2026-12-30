import type { Message, RefusedCode } from '@flux/protocol';
import { attachmentLimits } from '@flux/protocol';

import type { LongTexts } from './long-texts.ts';

// Whether nobody but this box itself has cut it. An agent must never be given only a part of what was
// said (1-log, 2.2).
const isWhole = ({ whole }: Message, long: Pick<LongTexts, 'piece'>): boolean =>
  typeof whole !== 'string' || long.piece(whole, 0) !== undefined;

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

// Why a box does not take a message, if it does not. As the real one has it, and a shared check holds
// both to it. Its files may still be on their way.
export const whyNotTaken = (
  message: Message,
  long: Pick<LongTexts, 'piece'>,
): RefusedCode | undefined => {
  if (!isWhole(message, long)) return 'unsupported';
  return hasRoom(message) ? undefined : 'not_possible';
};
