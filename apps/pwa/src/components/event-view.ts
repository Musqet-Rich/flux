import type { Attachment } from '@flux/protocol';

import type { IconName } from '../icons/icons.ts';

// A row's held state (ADR 0042 § 20), named here with the other types a row takes so EventItem.vue
// stays inside its import budget.
export type { HeldState } from '../store/held-writes.ts';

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
    | 'offered'
    | 'card';
  text: string;
  // The value behind the tap, stringified lazily; `undefined` means there is nothing to open.
  detail: unknown;
  tone: 'ok' | 'warn' | 'error' | null;
  href?: string;
  // The Agent call a `task` row opens.
  task?: string;
  // The message a `user` row answers.
  replyTo?: number;
  // The manager session that sent a `user` row the operator did not: a manager's message or
  // broadcast (ADR 0063 § 2), named by its title where the row is drawn (session-links.ts).
  sender?: string;
  // The files sent with a `user` row (ADR 0020); `thumbs` has the fetched images by id.
  attachments?: Attachment[];
  // The file an `offered` row offers for download (ADR 0036); its `text` is the agent's note.
  file?: Attachment;
  // A signal row's mark, before its text.
  icon?: IconName;
  // A push mark, after a note's text: a `push` row's (ADR 0063 § 3) or a notify's that asked to
  // ring (ADR 0061 § 1); absent when no push was asked for.
  push?: PushMark;
  // What a `card` row shows (a report, an open; describe-cards.ts).
  card?: CardView;
}

// Whether a push rang the phone: `pushed` (a notify's may still be held, which it cannot tell),
// `held` until quiet hours or a mute end, `unsent` when the box did not ring it. `title` is the
// longer reading, for a pointer that hovers the mark.
export interface PushMark {
  state: 'pushed' | 'held' | 'unsent';
  title: string;
}

// A card: its heading, the marks beside it (a report's kind and need), its body and labelled
// lines under it. `rich` text (a report's, the agent's own words) renders as Markdown with the
// shared folder's paths as links, as a reply does; the rest (an open's names) as plain text.
// `session` makes the body a link to that session (an open's new session), its text the name
// to fall back on.
export interface CardView {
  title: string;
  rich: boolean;
  badges: string[];
  body: string;
  session?: string;
  lines: CardLine[];
}

// A card's labelled line; with `session`, its text leads a link naming that session (an open's
// manager).
export interface CardLine {
  label: string;
  text: string;
  session?: string;
}
