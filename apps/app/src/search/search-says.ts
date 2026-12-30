import type { LineState } from '../connection/connection.ts';
import type { Found } from './message-search.ts';

const why = ({ code }: Found): string =>
  code === 'unsupported'
    ? 'Flux on your box cannot search messages yet. Update it there.'
    : 'Messages could not be searched. Change the words to try again.';

const ofMessages = (found: Found): string | undefined => {
  if (found.state === 'none') return undefined;
  if (found.state === 'asking') return 'Searching messages.';
  if (found.state === 'failed') return why(found);
  if (found.unfinished === true) return 'Some messages are not searched yet, so more may turn up.';
  return found.more === true ? 'These are the newest. Another word finds fewer.' : undefined;
};

// The line below what was found, if there is something to say. `count`: so many rows are shown.
export const searchSays = (
  { typed, count }: { typed: string; count: number },
  found: Found,
  line: LineState['state'],
): string | undefined => {
  if (typed.trim() === '') return undefined;
  if (found.state !== 'none' && line !== 'ready') {
    return 'No box can be reached, so messages are not searched now.';
  }
  return ofMessages(found) ?? (count === 0 ? 'Nothing found.' : undefined);
};
