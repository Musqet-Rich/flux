import type { Attachment, CommandArgs } from '@flux/protocol';
import { titleOf } from '@flux/protocol';

import type { AttachedFiles } from '../files/attached-files.ts';
import type { Directing } from '../list/directing.ts';
import type { Choice, NewFields } from './new-fields.ts';
import { newFields } from './new-fields.ts';
import type { Under } from './under-whom.ts';
import type { WorkPlace } from './work-place.ts';
import { workPlace } from './work-place.ts';

// All of a new session as it goes to its box.
export interface Written extends WorkPlace {
  text: string;
  files: readonly Attachment[];
  choice: Choice;
  under: Under;
}

export interface Places extends NewFields {
  attached: Pick<AttachedFiles, 'of' | 'send' | 'clear'>;
  direct: Directing['direct'];
}

// The files of the one that is not there yet are kept under this.
const place = '';

// Sends the files on their way. Nothing if nothing is written and there are none.
const take = (
  { attached, direct: _direct, ...fields }: Places,
  box: string,
  picked: Pick<Written, 'choice' | 'repo' | 'under'>,
): Written | undefined => {
  const written = newFields.read(fields);
  if (written.text === '' && attached.of(place).now().length === 0) return undefined;
  return { ...written, ...picked, files: attached.send(place, box) };
};

// What its box is asked for, and what that box has to have for it.
const orderOf = (
  { text, files, choice, under, ...work }: Written,
  box: string,
): { args: CommandArgs['session.open']; needs: readonly string[] | undefined } => ({
  args: {
    agent: choice.agent ?? 'claude',
    title: titleOf(text === '' ? (files[0]?.name ?? '') : text),
    message: { text, ...(files.length > 0 && { attachments: [...files] }) },
    ...workPlace.argsOf(work, box),
    ...(choice.model !== null && { model: choice.model }),
    ...(choice.effort !== null && { effort: choice.effort }),
    ...(under && 'reportsTo' in under && { reportsTo: under.reportsTo }),
  },
  needs: workPlace.needs(work),
});

// There is a session that has it. What was written after its time had run out is for another one.
const begun = (
  { attached, direct, ...fields }: Places,
  { text, files, under }: Written,
  session: string | undefined,
): void => {
  attached.clear(
    place,
    files.map(({ id }) => id),
  );
  newFields.empty(fields, text);
  if (session !== undefined && under && 'asDirector' in under) direct(session, under.seen);
};

export const writtenStart = { take, orderOf, begun };
