import { deleteTree } from './delete-tree.ts';
import { diskIn } from './disk-in.ts';

// Deletes it. Gives why it is still there, if another disk came into it meanwhile.
export const clearFolder = (folder: string, disk: bigint): string | undefined =>
  diskIn.named(deleteTree(folder, disk));
