import type { OfferedAgent, OfferedModel } from '@flux/protocol';

import type { Value } from '../connection/value-list.ts';
import { valuesNow } from '../page/values-now.ts';

// `null` is the default, and of a default the agent's own.
export interface ModelChoice {
  model: string | null;
  effort: string | null;
}

// What a session on a box runs on.
export interface Meant {
  // Missing if the box does not say what its agent has.
  model: OfferedModel | undefined;
  // `null` is the agent's own.
  effort: string | null;
  // What was chosen and is not there.
  lacks: Partial<Record<keyof ModelChoice, string>>;
}

// What this agent has on this box. Nothing if the box has not said it, or its agent does not.
const on = (values: readonly Value[], box: string, agent: string): OfferedAgent | undefined => {
  const info = values.find((one) => one.kind === 'box.info' && one.box === box);
  const agents = info?.kind === 'box.info' ? info.body.agents : undefined;
  const found = agents?.find(({ id }) => id === agent);
  return found === undefined || found.models.length === 0 ? undefined : found;
};

const defaults = (values: readonly Value[], agent: string): ModelChoice => ({
  model: valuesNow.setting(values, 'model', agent),
  effort: valuesNow.setting(values, 'effort', agent),
});

// As the box works it out (4-session-life, 3.8): what it does not have is the agent's own there.
const meant = (
  offered: OfferedAgent | undefined,
  chosen: ModelChoice,
  usual: ModelChoice,
): Meant => {
  const [id, effort] = [chosen.model ?? usual.model, chosen.effort ?? usual.effort];
  if (offered === undefined) return { model: undefined, effort, lacks: {} };
  const own = offered.models.find((one) => one.id === offered.own);
  const found = offered.models.find((one) => one.id === id);
  const model = found ?? own;
  const hasEffort = effort === null || model === undefined || model.efforts.includes(effort);
  return {
    model,
    effort: hasEffort ? effort : null,
    lacks: {
      ...(id !== null && found === undefined && { model: id }),
      ...(!hasEffort && { effort }),
    },
  };
};

export const offeredModels: { on: typeof on; defaults: typeof defaults; meant: typeof meant } = {
  on,
  defaults,
  meant,
};
