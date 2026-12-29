import type { OfferedAgent } from '@flux/protocol';

import type { BoxOffer } from '../model/default-options.ts';
import { offeredModels } from '../model/offered-models.ts';
import { boxChoices } from '../new/box-choices.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useWatched } from './useWatched.ts';

interface AgentOffers {
  agent: string;
  boxes: readonly BoxOffer[];
}

// Each agent that a box has, with what it offers on every box. The one Flux starts sessions with is
// there in any case, as a default of it can be set already.
export const useBoxOffers = ({
  connection,
}: Pick<AppParts, 'connection'>): readonly AgentOffers[] => {
  const { values } = useWatched(connection.values);
  const { boxes } = useWatched(connection.boxes);
  const { all } = boxChoices(boxes, values, null);
  const agents = values.flatMap((one): readonly OfferedAgent[] =>
    one.kind === 'box.info' ? (one.body.agents ?? []) : [],
  );
  return [...new Set(['claude', ...agents.map(({ id }) => id)])].map((agent) => ({
    agent,
    boxes: all.map(({ box, name }) => ({ name, offered: offeredModels.on(values, box, agent) })),
  }));
};
