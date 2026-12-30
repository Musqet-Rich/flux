import type { Asked } from '../details/context-now.ts';
import { contextNow } from '../details/context-now.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { valuesNow } from '../page/values-now.ts';
import { useWatched } from './useWatched.ts';

export interface ContextView {
  // "Compact at", as it is in force.
  setting: number;
  // How the last press of each button stands.
  compacting: Asked;
  clearing: Asked;
}

// What was asked about the context of a session, as it is now.
export const useSessionContext = (
  { clock, connection }: Pick<AppParts, 'clock' | 'connection'>,
  { row }: Pick<FoundSession, 'row'>,
): ContextView => {
  const { values } = useWatched(connection.values);
  const { boxes } = useWatched(connection.boxes);
  const commands = useWatched(connection.commands);
  const where = {
    isUp: useWatched(connection).state === 'ready',
    isAwake: boxes.find(({ box }) => box === row.owner)?.awake,
    now: useWatched(clock) - clock.ahead(),
  };
  return {
    setting: valuesNow.setting(values, 'compact-at') ?? 0,
    compacting: contextNow.asked(commands, row, 'session.compact', where),
    clearing: contextNow.asked(commands, row, 'session.clear', where),
  };
};
