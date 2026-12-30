import { reasonOf } from '../chat/reason-of.ts';
import type { Upload } from './uploads.ts';

const percent = (has: number, size: number): string =>
  `${String(Math.min(99, Math.floor((has / size) * 100)))}%`;

const holdUps: ReadonlyMap<string, string> = new Map([
  ['disk_full', 'The disk of your box is full. This is tried again.'],
  ['too_much', 'Your box holds too many files that wait. This is tried again.'],
  [
    'elsewhere',
    'This app is connected to another box now. It goes on once it is back at this one.',
  ],
]);

interface Way {
  size: number;
  // As this page sends it.
  upload: Upload | undefined;
  // What the box has of one that this page does not send.
  arrived: number | undefined;
  isUp: boolean;
}

// How a file of a message that waits stands. Nothing once its box has it, or while nobody knows.
export const wayText = ({ size, upload, arrived, isUp }: Way): string | undefined => {
  if (upload === undefined) {
    return arrived === undefined || arrived >= size
      ? undefined
      : `${percent(arrived, size)} has come. The rest can only come from the page where it was added. If that is closed, remove this message and send it again.`;
  }
  const { state, has, code = '' } = upload;
  if (state === 'done') return undefined;
  if (state === 'failed') return `Not sent: ${reasonOf(code)}.`;
  if (state === 'waits') return holdUps.get(code);
  return `${percent(has, size)} sent${isUp ? '' : '. It goes on once your box can be reached.'}`;
};
