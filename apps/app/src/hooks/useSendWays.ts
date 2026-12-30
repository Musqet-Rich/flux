import type { SendWays } from '../chat/send-ways.ts';
import { sendWays } from '../chat/send-ways.ts';
import type { SessionView } from '../connection/live-session.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useWatched } from './useWatched.ts';

// What there is to say of a send in the session that is open.
export const useSendWays = (
  { connection }: Pick<AppParts, 'connection'>,
  { row, box }: FoundSession,
  { queue }: Pick<SessionView, 'queue'>,
  mode: 'steer' | 'queue',
): SendWays | undefined => {
  const { boxes } = useWatched(connection.boxes);
  const isAway = boxes.some((one) => one.box === row.owner && !one.awake);
  return sendWays(mode, {
    isWorking: row.state?.run === 'working',
    queue,
    asleep: isAway ? (box ?? 'Its box') : undefined,
  });
};
