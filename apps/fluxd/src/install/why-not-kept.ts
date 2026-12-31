import { rcFormat } from '@flux/protocol';

import { dataFormat } from '../aside/data-format.ts';
import { moveMark } from '../aside/move-mark.ts';
import { whatStays } from '../aside/what-stays.ts';
import { StartError } from '../start-error.ts';

// Why this fluxd cannot go on with the box in this folder, or nothing if it can.
export const whyNotKept = (folder: string): string | undefined => {
  if (moveMark.isThere(folder)) return 'it was being moved when that was cut off';
  if (!whatStays.hasKey(folder)) return 'its key is not there';
  try {
    const format = dataFormat.read(folder) ?? rcFormat;
    if (format === rcFormat) return undefined;
    return `${format < rcFormat ? 'an earlier' : 'a later'} fluxd wrote it, and this one cannot read it`;
  } catch (error) {
    if (!(error instanceof StartError)) throw error;
    return 'nothing says in which form its data is';
  }
};
