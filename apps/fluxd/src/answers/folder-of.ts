import type { FrameError } from '@flux/protocol';

import type { ReadsFrom } from './reading.ts';
import { refusal as no } from './refusal.ts';
import { whereIs } from './where-is.ts';

// The folder of a session of this box, or why there is none.
export const folderOf = (
  from: Pick<ReadsFrom, 'self' | 'store' | 'members'>,
  session: string,
): string | { error: FrameError } => {
  const where = whereIs(from, session);
  if (where === 'away') return no('away', 'the box of this session cannot be reached now');
  if (where === 'nowhere') return no('not_found', 'there is no such session');
  const folder = from.store.values('session.state', session)[0]?.body.folder;
  return folder ?? no('no_folder', 'this session has no folder yet');
};
