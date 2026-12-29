// The longest a box takes.
const longest = 4096;

// What is wrong with a folder as it is written, before anybody is asked. A box knows no `~`, and no
// folder to begin from.
export const folderText = (folder: string): string | undefined => {
  const path = folder.trim();
  if (path === '') return undefined;
  if (!path.startsWith('/')) return 'Write the whole path of the folder, from the first / on.';
  return path.length > longest ? 'The path is too long.' : undefined;
};
