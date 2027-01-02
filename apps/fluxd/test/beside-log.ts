import { AccountWishes } from '../src/account-wishes.ts';
import type { Attachments } from '../src/attachments/attachments.ts';
import { awakeClock, type AwakeClock } from '../src/away/awake-clock.ts';
import { boxesAwake, type BoxesAwake } from '../src/connection/boxes-awake.ts';
import { type Notes, openNotes } from '../src/notes/open-notes.ts';
import { Patience } from '../src/team/patience.ts';
import { filesIn } from './files-in.ts';
import { bareBox } from './bare-box.ts';

// What a box keeps outside its log: the files of messages in this data folder and
// when it was last awake.
export const besideLog = (
  folder: string,
  now?: () => number,
): Omit<typeof bareBox, 'notes' | 'others'> & {
  attachments: Attachments;
  awake: AwakeClock;
  notes: Notes;
  patience: Patience;
  others: BoxesAwake;
} => ({
  ...bareBox,
  attachments: filesIn(folder, now),
  awake: awakeClock(folder, now),
  patience: new Patience(),
  // Or the boxes of a test would hear of each other's.
  accountWishes: new AccountWishes(),
  others: boxesAwake(),
  notes: openNotes(folder, () => {}),
});
