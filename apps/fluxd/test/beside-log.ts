import type { Attachments } from '../src/attachments/attachments.ts';
import { awakeClock, type AwakeClock } from '../src/away/awake-clock.ts';
import { filesIn } from './files-in.ts';
import { bareBox } from './bare-box.ts';

// What a box keeps outside its log: the files of messages in this data folder and
// when it was last awake.
export const besideLog = (
  folder: string,
  now?: () => number,
): typeof bareBox & { attachments: Attachments; awake: AwakeClock } => ({
  ...bareBox,
  attachments: filesIn(folder, now),
  awake: awakeClock(folder, now),
});
