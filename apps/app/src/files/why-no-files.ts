import { attachmentLimits } from '@flux/protocol';

import type { LineState } from '../connection/connection.ts';

// Why nothing can be added to a message for this box, if it cannot. A file goes only to the box that
// the app is connected to: sending it on to another is not built yet.
export const whyNoFiles = (line: LineState, box: string | undefined): string | undefined => {
  if (line.state !== 'ready') return 'Files can be added once your box can be reached.';
  if (box !== undefined && line.box !== undefined && line.box !== box) {
    return 'Files can only go to the box that this app is connected to, and this is another one.';
  }
  return line.features.includes(attachmentLimits.name)
    ? undefined
    : 'Your box is too old to take files. Update Flux on it.';
};
