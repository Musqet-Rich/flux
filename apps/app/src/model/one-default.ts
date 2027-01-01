import type { OfferedAgent } from '@flux/protocol';

import type { ModelOptions, Option } from './model-options.ts';
import type { ModelChoice } from './offered-models.ts';
import { realName } from './real-name.ts';

// An agent may have a "Default" in its own list. For a new session that says the same as the first line, as
// long as the settings name no model and its box knows that both run the same now: then only the first is
// there, with what the box says of it. One that was chosen is always there to see.
const models = (
  offered: OfferedAgent | undefined,
  { models: all, default: byDefault }: Pick<ModelOptions, 'models' | 'default'>,
  { here, usual }: Record<'here' | 'usual', ModelChoice>,
): readonly Option[] => {
  const own = offered?.models.find(({ id }) => id === offered.own);
  const runs = own?.runs ?? undefined;
  const isTwin =
    own !== undefined &&
    realName.isCalledDefault(own.name) &&
    runs !== undefined &&
    runs === byDefault?.runs &&
    usual.model === null &&
    here.model !== own.id;
  if (!isTwin) return all;
  const [first, ...others] = all.filter(({ value }) => value !== own.id);
  return first === undefined ? [] : [{ ...first, about: own.about ?? undefined }, ...others];
};

export const oneDefault = { models };
