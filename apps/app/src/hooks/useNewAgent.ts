import type { BoxInfo, OfferedAgent } from '@flux/protocol';

import { boxInfo } from '../model/box-info.ts';
import { modelText } from '../model/model-text.ts';
import type { BoxChoice } from '../new/box-choices.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useWatched } from './useWatched.ts';

export interface NewAgent {
  // Those that the box has. Nothing if it has not said so.
  all: readonly OfferedAgent[] | undefined;
  // What the box says of itself.
  info: BoxInfo | undefined;
  // The id of the one it starts with.
  meant: string;
  // Most sessions run on it, so it need not be named each time.
  isUsual: boolean;
  // The box has said what it has, and that is nothing Flux can run.
  hasNone: boolean;
  // Why the one that is meant cannot be used, if its box says so.
  trouble: string | undefined;
  // What was chosen for another box, and is not here. Not said if there is nothing to start with.
  lost: string | undefined;
  pick: (agent: string) => void;
}

const usual = 'claude';

// The agent for a session that is not there yet, on the box that is meant.
export const useNewAgent = (
  { connection, fresh }: Pick<AppParts, 'connection' | 'fresh'>,
  box: BoxChoice | undefined,
): NewAgent => {
  const { values } = useWatched(connection.values);
  const wanted = useWatched(fresh.choice).agent ?? usual;
  const info = box && boxInfo(values, box.box);
  const all = info?.agents ?? undefined;
  const ids = all?.map(({ id }) => id) ?? [];
  const meant = [wanted, usual].find((id) => ids.includes(id)) ?? ids[0] ?? usual;
  const hasNone = all !== undefined && !ids.includes(meant);
  const { agentName } = modelText;
  const lacks = all ? 'does not have' : 'has not said that it has';
  return {
    all,
    info,
    meant,
    isUsual: meant === usual,
    hasNone,
    trouble: all?.find(({ id }) => id === meant)?.trouble ?? undefined,
    lost:
      box !== undefined && meant !== wanted && !hasNone
        ? `${box.name} ${lacks} ${agentName(wanted)}, so it starts with ${agentName(meant)}.`
        : undefined,
    pick: (agent) => {
      fresh.kept.toAgent(wanted, agent);
    },
  };
};
