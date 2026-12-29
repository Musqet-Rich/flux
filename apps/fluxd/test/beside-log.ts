import type { Attachments } from '../src/attachments/attachments.ts';
import { filesIn } from './files-in.ts';
import { noDetails } from './no-details.ts';

// What a box keeps outside its log: the files of messages in this data folder, and no details.
export const besideLog = (
  folder: string,
  now?: () => number,
): { details: typeof noDetails; attachments: Attachments } => ({
  details: noDetails,
  attachments: filesIn(folder, now),
});
