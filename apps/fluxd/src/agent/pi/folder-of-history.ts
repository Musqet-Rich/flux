import { headerOfHistory } from './header-of-history.ts';

// The folder that a history belongs to, by its first line. Pi goes on in that one, whatever folder it
// is started in.
export const folderOfHistory = async (path: string): Promise<string | undefined> => {
  const { cwd } = await headerOfHistory(path);
  return typeof cwd === 'string' ? cwd : undefined;
};
