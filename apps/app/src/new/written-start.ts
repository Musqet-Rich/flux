import type { Attachment, CommandArgs } from '@flux/protocol';

import { cutEnds } from '../chat/cut-ends.ts';
import type { Watchable } from '../connection/watched.ts';
import type { AttachedFiles } from '../files/attached-files.ts';
import { titleOf } from './title-of.ts';

// What is written for a session that is not there yet, as it goes to its box.
export interface Written {
  text: string;
  path: string;
  files: readonly Attachment[];
}

interface Places {
  draft: Watchable<string>;
  folder: Watchable<string>;
  attached: Pick<AttachedFiles, 'of' | 'send' | 'clear'>;
}

// The files of the one that is not there yet are kept under this.
const place = '';

// Sends the files on their way. Nothing if nothing is written and there are none.
const take = ({ draft, folder, attached }: Places, box: string): Written | undefined => {
  const text = cutEnds(draft.now());
  if (text === '' && attached.of(place).now().length === 0) return undefined;
  return { text, path: folder.now().trim(), files: attached.send(place, box) };
};

const argsOf = ({ text, path, files }: Written, box: string): CommandArgs['session.open'] => ({
  agent: 'claude',
  title: titleOf(text === '' ? (files[0]?.name ?? '') : text),
  message: { text, ...(files.length > 0 && { attachments: [...files] }) },
  ...(path === '' ? {} : { repo: { box, folder: path } }),
});

// There is a session that has it. What was written after its time had run out is for another one.
const empty = ({ draft, folder, attached }: Places, { text, files }: Written): void => {
  const ids = files.map(({ id }) => id);
  attached.clear(place, ids);
  if (cutEnds(draft.now()) !== text) return;
  draft.set('');
  folder.set('');
};

export const writtenStart = { take, argsOf, empty };
