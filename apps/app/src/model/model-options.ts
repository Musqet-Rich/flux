import type { OfferedAgent } from '@flux/protocol';

import { modelText } from './model-text.ts';
import type { Meant, ModelChoice } from './offered-models.ts';
import { offeredModels } from './offered-models.ts';

export interface Option {
  value: string | null;
  name: string;
}

export interface ModelOptions {
  models: readonly Option[];
  efforts: readonly Option[];
  // What the choice comes to.
  meant: Meant;
}

const { defaultModel, defaultEffort, effortName } = modelText;
const none: ModelChoice = { model: null, effort: null };

// What was chosen is always there to see, also if the box does not have it.
const withChosen = (all: readonly Option[], chosen: string | null, name: string): Option[] =>
  all.some(({ value }) => value === chosen) ? [...all] : [...all, { value: chosen, name }];

// What can be chosen for one session on a box, the default first. The agent's own effort is not
// among them if there is another default, as there is no way to ask for it.
export const modelOptions = (
  offered: OfferedAgent | undefined,
  chosen: ModelChoice,
  usual: ModelChoice,
): ModelOptions => {
  const meant = offeredModels.meant(offered, chosen, usual);
  const byDefault = offeredModels.meant(offered, none, usual);
  const effortByDefault = offeredModels.meant(offered, { ...chosen, effort: null }, usual);
  const models = (offered?.models ?? []).map(({ id, name }) => ({ value: id, name }));
  const efforts = (meant.model?.efforts ?? []).map((id) => ({ value: id, name: effortName(id) }));
  return {
    models: withChosen(
      [{ value: null, name: defaultModel(byDefault) }, ...models],
      chosen.model,
      offered === undefined ? String(chosen.model) : `${String(chosen.model)} (not there)`,
    ),
    efforts: withChosen(
      [{ value: null, name: defaultEffort(effortByDefault) }, ...efforts],
      chosen.effort,
      effortName(chosen.effort ?? '') + (meant.model === undefined ? '' : ' (not with this model)'),
    ),
    meant,
  };
};
