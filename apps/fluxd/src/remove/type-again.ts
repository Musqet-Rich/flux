import { dataFolder } from '../data-folder.ts';
import { realFolder } from './real-folder.ts';
import { removeWords } from './remove-words.ts';
import type { ToRemove } from './to-remove.ts';
import { typedPath } from './typed-path.ts';

// What to type once more, after the service may be gone: only its file may have had the data folder.
export const typeAgain = (
  { env, home, isWithData }: Pick<ToRemove, 'env' | 'home' | 'isWithData'>,
  data: string,
): string => {
  const typed = removeWords.typed(isWithData);
  if (realFolder(dataFolder(env, home)) === data) return typed;
  const path = typedPath(data);
  return path === undefined
    ? `${typed}, with FLUXD_DATA set to the data folder that is named above`
    : `env FLUXD_DATA=${path} ${typed}`;
};
