import type { ModelOptions } from '../model/model-options.ts';
import { modelOptions } from '../model/model-options.ts';
import { modelText } from '../model/model-text.ts';
import type { ModelChoice } from '../model/offered-models.ts';
import { offeredModels } from '../model/offered-models.ts';
import { oneDefault } from '../model/one-default.ts';
import type { BoxChoice } from '../new/box-choices.ts';
import type { Choice } from '../new/new-fields.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { NewAgent } from './useNewAgent.ts';
import { useNewAgent } from './useNewAgent.ts';
import type { NewUnder } from './useNewUnder.ts';
import { useNewUnder } from './useNewUnder.ts';
import { useWatched } from './useWatched.ts';

export interface NewModel {
  // What it is a model of.
  tool: NewAgent;
  // Whom it reports to, which not every tool can.
  team: NewUnder;
  options: ModelOptions;
  // Whether the box has said what its agent has.
  isKnown: boolean;
  // Only what this box has: it may have been chosen for another one.
  choice: Choice;
  // Whether what nobody chose for this session comes from the settings. Else it is the agent's own.
  fromSettings: Record<keyof ModelChoice, boolean>;
  // What was chosen for another box, or with another model, and is not here.
  lost: string | undefined;
  pick: (more: Partial<ModelChoice>) => void;
}

// The model and effort for a session that is not there yet, on the box that is meant.
export const useNewModel = (
  { connection, fresh }: Pick<AppParts, 'connection' | 'fresh'>,
  box: BoxChoice | undefined,
): NewModel => {
  const { values } = useWatched(connection.values);
  const wanted = useWatched(fresh.choice);
  const tool = useNewAgent({ connection, fresh }, box);
  const agent = tool.meant;
  const usual = offeredModels.defaults(values, agent);
  const offered = box === undefined ? undefined : offeredModels.on(values, box.box, agent);
  const model =
    offered?.models.some(({ id }) => id === wanted.model) === true ? wanted.model : null;
  const { meant } = modelOptions(offered, { model, effort: null }, usual);
  const hasEffort = wanted.effort !== null && meant.model?.efforts.includes(wanted.effort) === true;
  const choice = { agent, model, effort: hasEffort ? wanted.effort : null };
  // What was wanted and is neither here nor the default.
  const lost = {
    ...(wanted.model !== model && { model: wanted.model }),
    ...(wanted.effort !== choice.effort && { effort: wanted.effort }),
  };
  const all = modelOptions(offered, choice, usual);
  const options = { ...all, models: oneDefault.models(offered, all, { here: choice, usual }) };
  const { lacks } = options.meant;
  return {
    tool,
    team: useNewUnder({ connection, fresh }, { agent, box: box?.box }),
    options,
    isKnown: offered !== undefined,
    choice,
    fromSettings: {
      model: usual.model !== null && lacks.model === undefined,
      effort: usual.effort !== null && lacks.effort === undefined,
    },
    lost: offered && box && modelText.lostText(lost, meant.model, box.name),
    pick: (more) => {
      // An effort that another model lacks is there again with the one that has it.
      const effort = wanted.agent === undefined || wanted.agent === agent ? wanted.effort : null;
      fresh.choice.set({ ...choice, ...(more.model !== undefined && { effort }), ...more });
    },
  };
};
