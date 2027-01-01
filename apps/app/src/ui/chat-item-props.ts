import type { Names } from '../chat/name-text.ts';
import type { Goal } from '../chat/sought.ts';
import type { ReadWhole } from '../hooks/useWholeText.ts';
import type { AppParts } from '../page/app-parts.ts';

// What anything in a chat is drawn with.
export interface ChatItemProps {
  session: string;
  names: Names;
  read: ReadWhole;
  // To show a file, to download one, and to go to a session or a message that is named.
  parts: Pick<AppParts, 'readFile' | 'connection' | 'downloads' | 'navigation' | 'sought'>;
  // If the operator looked for it.
  goal: Goal | undefined;
}
