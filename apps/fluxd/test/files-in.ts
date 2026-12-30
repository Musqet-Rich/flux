import { join } from 'node:path';

import { Attachments } from '../src/attachments/attachments.ts';

// The files that came with messages, as a box with this data folder keeps them.
export const filesIn = (
  folder: string,
  now: () => number = () => 1000,
  warn: (sentence: string) => void = () => {},
): Attachments => new Attachments({ folder: join(folder, 'attachments'), now, warn });
