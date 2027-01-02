import { attachmentLimits, folderFiles, terminalAsks } from '@flux/protocol';

import type { Members } from './members/members.ts';
import { typeOf } from './members/type-of.ts';

// What this fluxd can do beyond 3.0 (2-messages-versions, 2.6).
const all: readonly string[] = [
  attachmentLimits.name,
  'only-to-know',
  'fresh',
  'reply',
  'rename',
  terminalAsks.name,
  'worktree',
  'changes',
  'files',
  folderFiles.shared,
  // It calls other boxes and says which are awake.
  'boxes',
];

// Of this box. No setting counts that a limited member writes, so one cannot make a session the Director
// (3-security, 3.5).
export const featuresOf = (members: Pick<Members, 'all'>, box: string): readonly string[] =>
  typeOf(members, box) === 'limited' ? all : [...all, 'open-director'];
