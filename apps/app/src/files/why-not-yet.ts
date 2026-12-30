import type { Attached } from './attached-files.ts';
import { limitsText } from './limits-text.ts';

// Why a message cannot go with these files, if it cannot.
export const whyNotYet = (files: readonly Attached[]): string | undefined => {
  if (files.some(({ state }) => state === 'making')) return 'The files are being made ready.';
  const unread = files.find(({ state }) => state === 'unread');
  return unread
    ? `This device cannot read “${unread.name}”. Take it out to send the message.`
    : limitsText(files);
};
