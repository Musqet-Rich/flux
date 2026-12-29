import type { LineState } from '../connection/connection.ts';
import type { SessionsView } from '../connection/session-list.ts';
import { lineText } from './line-text.ts';

// What to say in place of a session that is not in the list. That it is not there can only be known
// once the whole list is.
export const missingText = (line: LineState, view: SessionsView): string | undefined =>
  view.state === 'ready'
    ? 'This session is not in your list.'
    : lineText(line, { ...view, sessions: [], leftOut: 0 }).list;
