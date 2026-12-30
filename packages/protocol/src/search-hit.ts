import type { Place } from './fields.ts';
import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { FoundPart } from './search-text.ts';

// A row of what `search` answers (2-messages-versions, 2.4).
export interface SearchHit {
  session: string;
  // Of the message. The app opens the session there.
  place: Place;
  // A short piece of it. Line ends are spaces.
  text: string;
  // Where the words are in `text`.
  found?: FoundPart[] | undefined;
  // Who wrote it. `title`: it is not a message, but what the session is called.
  by?: 'operator' | 'agent' | 'title' | undefined;
  // What the session is called now. The list of an app lacks those that were settled long ago.
  title?: string | undefined;
  time?: number | undefined;
}

const { isShape, isOneOf, isOptional, isList, isString } = guards;
const { isCount, isPlace, isTime } = fields;

export const searchHit: Guard<SearchHit> = isShape<SearchHit>({
  session: ids.isSession,
  place: isPlace,
  text: isString,
  found: isOptional(isList(isShape<FoundPart>({ at: isCount, length: isCount }))),
  by: isOptional(isOneOf(['operator', 'agent', 'title'])),
  title: isOptional(isString),
  time: isOptional(isTime),
});
