import type { Reply } from '@flux/protocol';

import type { AttachedFiles } from '../files/attached-files.ts';
import type { Drafts } from './drafts.ts';

interface Box {
  drafts: Pick<Drafts, 'of' | 'replyOf' | 'asChosen'>;
  attached: Pick<AttachedFiles, 'of'>;
}

const isSame = (one: Reply | undefined, other: Reply | undefined): boolean =>
  one?.entry.log === other?.entry.log && one?.entry.seq === other?.entry.seq;

// Whether a text that answered this can go back in the message box. One message answers one other, so the
// text there and this one would both answer what only one of them did.
const fits = ({ drafts, attached }: Box, session: string, reply: Reply | undefined): boolean => {
  const chosen = drafts.replyOf(session).now();
  const isEmpty =
    drafts.of(session).now().trim() === '' &&
    chosen === undefined &&
    attached.of(session).now().length === 0;
  return isEmpty || isSame(chosen, reply);
};

// Puts a text back there with what it answered, below what is there already. Says whether it did: if it does
// not fit, all stays as it is.
const bring = (box: Box, session: string, text: string, reply: Reply | undefined): boolean => {
  if (!fits(box, session, reply)) return false;
  const { drafts } = box;
  const draft = drafts.of(session);
  draft.set([draft.now(), text].filter((one) => one.trim() !== '').join('\n'));
  const chosen = drafts.replyOf(session);
  // One that was only sent has no words with it.
  if (reply !== undefined && chosen.now() === undefined) {
    chosen.set(reply.from === undefined ? (drafts.asChosen(reply.entry) ?? reply) : reply);
  }
  return true;
};

export const bringBack = { fits, bring };
