import type { Message } from '@flux/protocol';

// Files that come with a message, and the rest of a long one, are not kept by any box yet. An
// agent must never be given only a part of what was said (1-log, 2.2).
export const isWhole = ({ attachments, whole }: Message): boolean =>
  (attachments ?? []).length === 0 && typeof whole !== 'string';
