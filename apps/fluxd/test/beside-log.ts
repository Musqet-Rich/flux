import type { Attachments } from '../src/attachments/attachments.ts';
import { filesIn } from './files-in.ts';
import { bareBox } from './bare-box.ts';

// What a box keeps outside its log: the files of messages in this data folder, and nothing else.
export const besideLog = (
  folder: string,
  now?: () => number,
): typeof bareBox & { attachments: Attachments } => ({
  ...bareBox,
  attachments: filesIn(folder, now),
});
