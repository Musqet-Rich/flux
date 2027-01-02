import { rcFormat } from '@flux/protocol';
import { join } from 'node:path';

import { dataFormat } from '../aside/data-format.ts';
import { moveMark } from '../aside/move-mark.ts';
import { whatStays } from '../aside/what-stays.ts';
import { isMemberList } from '../is-member-list.ts';
import { StartError } from '../start-error.ts';

export interface NotKept {
  readonly says: string;
  // The form of the data, if it is known and another one. Only the fluxd that wrote it, or a later one of the
  // same form, can go on with it.
  readonly form?: 'earlier' | 'later';
}

// Why this fluxd cannot go on with the box in this folder, or nothing if it can.
export const whyNotKept = (folder: string): NotKept | undefined => {
  if (moveMark.isThere(folder)) return { says: 'it was being moved when that was cut off' };
  if (!whatStays.hasKey(folder)) return { says: 'its key is not there' };
  // Such as after a deletion that was cut off. A fluxd that was started on that since has left an empty one.
  if (!isMemberList(join(folder, 'members.db'))) {
    return { says: 'its member list is not there or not whole, so it does not start any more' };
  }
  try {
    const format = dataFormat.read(folder) ?? rcFormat;
    if (format === rcFormat) return undefined;
    return format < rcFormat
      ? { says: 'an earlier fluxd wrote it, and this one cannot read it', form: 'earlier' }
      : { says: 'a later fluxd wrote it, and this one cannot read it', form: 'later' };
  } catch (error) {
    if (!(error instanceof StartError)) throw error;
    return { says: 'nothing says in which form its data is' };
  }
};
