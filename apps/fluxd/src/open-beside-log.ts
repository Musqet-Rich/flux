import type { BoxAttachments } from './open-attachments.ts';
import { openAttachments } from './open-attachments.ts';
import type { BoxDetails } from './open-details.ts';
import { openDetails } from './open-details.ts';

export type BesideLog = Pick<BoxDetails, 'details' | 'close'> & Pick<BoxAttachments, 'attachments'>;

// What a box keeps of its sessions outside the log (1-log, 2.1).
export const openBesideLog = (
  folder: string,
  options: Parameters<typeof openAttachments>[1],
): BesideLog => {
  const { details, close } = openDetails(folder, options);
  const files = openAttachments(folder, options);
  return {
    details,
    attachments: files.attachments,
    close: () => {
      files.close();
      return close();
    },
  };
};
