import { attachmentLimits, folderFiles, terminalAsks } from '@flux/protocol';

// What this fluxd can do beyond 3.0 (2-messages-versions, 2.6).
export const features: readonly string[] = [
  attachmentLimits.name,
  'only-to-know',
  terminalAsks.name,
  'worktree',
  'changes',
  'files',
  folderFiles.shared,
];
