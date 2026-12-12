import type { Attachment } from '@flux/protocol';

import type { IconName } from '../icons/icons.ts';

// Fetches a stored file whole (attach.read), reporting the fraction fetched; an `offered` row's
// card calls it for Download and Share (the store's `fetchAttachment`).
export type FetchFile = (a: Attachment, onProgress: (fraction: number) => void) => Promise<Blob>;

// One entry of the session timeline, as EventItem.vue renders it (describe-event.ts builds it).
export interface EventView {
  kind:
    | 'user'
    | 'assistant'
    | 'tool'
    | 'note'
    | 'link'
    | 'warning'
    | 'divider'
    | 'task'
    | 'report'
    | 'offered';
  text: string;
  // The value behind the tap, stringified lazily; `undefined` means there is nothing to open.
  detail: unknown;
  tone: 'ok' | 'warn' | 'error' | null;
  href?: string;
  // The Agent call a `task` row opens.
  task?: string;
  // The message a `user` row answers.
  replyTo?: number;
  // The files sent with a `user` row (ADR 0020); `thumbs` has the fetched images by id.
  attachments?: Attachment[];
  // The file an `offered` row offers for download (ADR 0036); its `text` is the agent's note.
  file?: Attachment;
  // A signal row's mark, before its text.
  icon?: IconName;
  // A notify's push mark, after its text (ADR 0061 § 1): true when it rang the phone, false when
  // the agent asked and the box did not ring; absent when no push was asked for.
  pushed?: boolean;
}
