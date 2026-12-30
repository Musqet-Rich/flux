import type { Connection } from '../connection/connection.ts';
import type { Drafts } from './drafts.ts';
import { drafts } from './drafts.ts';
import { Edits } from './edits.ts';

// What the operator has written and not sent.
export interface WrittenParts {
  drafts: Drafts;
  // The messages of the queue that are being changed.
  edits: Edits;
}

export const writtenParts = (connection: Connection): WrittenParts => ({
  drafts: drafts(),
  edits: new Edits(connection),
});
