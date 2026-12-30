import type { ChatItem } from './chat-item.ts';
import type { Names } from './name-text.ts';
import { nameText } from './name-text.ts';

type Stopped = Extract<ChatItem, { kind: 'stopped' }>;

// Who stopped a turn, who had the session go on, and what came of that turn.
export const stoppedText = (
  { by, startedBy, more }: Pick<Stopped, 'by' | 'startedBy' | 'more'>,
  names: Names,
): string =>
  [
    `Stopped by ${nameText.text(by, names)}`,
    startedBy === undefined ? undefined : `Started again by ${nameText.text(startedBy, names)}`,
    more,
  ]
    .filter((part) => part !== undefined)
    .join('. ');
