import type { AppParts } from '../page/app-parts.ts';
import { boxInfo } from '../model/box-info.ts';
import { useWatched } from './useWatched.ts';

// Whether this box, asleep or not, knows of a message that answers another. If not, it refuses one. Missing
// while the box has not said what it can do.
export const useKnowsReply = (
  { connection }: Pick<AppParts, 'connection'>,
  box: string,
): boolean | undefined => {
  const info = boxInfo(useWatched(connection.values).values, box);
  return info && (info.features ?? []).includes('reply');
};
