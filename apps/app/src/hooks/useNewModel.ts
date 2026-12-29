import type { ModelOptions } from '../model/model-options.ts';
import { modelOptions } from '../model/model-options.ts';
import type { ModelChoice } from '../model/offered-models.ts';
import { offeredModels } from '../model/offered-models.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useWatched } from './useWatched.ts';

export interface NewModel {
  options: ModelOptions;
  // Whether the box has said what its agent has.
  isKnown: boolean;
  // Only what this box has: it may have been chosen for another one.
  choice: ModelChoice;
  pick: (more: Partial<ModelChoice>) => void;
}

// The model and effort for a session that is not there yet, on the box that is meant.
export const useNewModel = (
  { connection, fresh }: Pick<AppParts, 'connection' | 'fresh'>,
  box: string | undefined,
): NewModel => {
  const { values } = useWatched(connection.values);
  const wanted = useWatched(fresh.choice);
  const usual = offeredModels.defaults(values, 'claude');
  const offered = box === undefined ? undefined : offeredModels.on(values, box, 'claude');
  const model =
    offered?.models.some(({ id }) => id === wanted.model) === true ? wanted.model : null;
  const { meant } = modelOptions(offered, { model, effort: null }, usual);
  const hasEffort = wanted.effort !== null && meant.model?.efforts.includes(wanted.effort) === true;
  const choice = { model, effort: hasEffort ? wanted.effort : null };
  return {
    options: modelOptions(offered, choice, usual),
    isKnown: offered !== undefined,
    choice,
    pick: (more) => {
      fresh.choice.set({ ...choice, ...more });
    },
  };
};
