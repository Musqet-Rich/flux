import type { OfferedAgent } from '@flux/protocol';

import type { Option } from './model-options.ts';
import { modelText } from './model-text.ts';
import type { ModelChoice } from './offered-models.ts';
import { offeredModels } from './offered-models.ts';
import { realName } from './real-name.ts';

// A box, and what an agent has there, if that is known.
export interface BoxOffer {
  name: string;
  offered: OfferedAgent | undefined;
}

interface DefaultOptions {
  models: readonly Option[];
  efforts: readonly Option[];
  // What is not so on every box.
  modelNotes: readonly string[];
  effortNotes: readonly string[];
}

const { effortName, unknownText } = modelText;
const none: ModelChoice = { model: null, effort: null };

const onlyOnce = (all: readonly Option[]): Option[] =>
  [...new Map(all.toReversed().map((one) => [one.value, one])).values()].toReversed();

const listed = new Intl.ListFormat('en-GB');

const ownName = (names: ReadonlySet<string | undefined>): string => {
  const [name] = names;
  return names.size === 1 && name !== undefined
    ? `The agent's own, ${name} (default)`
    : "The agent's own (default)";
};

const chosenAs = (id: string | null, name: string): Option[] =>
  id === null ? [] : [{ value: id, name }];

// What can be chosen as the default of an agent: all that any box has, and which box lacks it.
export const defaultOptions = (boxes: readonly BoxOffer[], chosen: ModelChoice): DefaultOptions => {
  const known = boxes.flatMap(({ name, offered }) =>
    offered === undefined
      ? []
      : [{ name, offered, meant: offeredModels.meant(offered, chosen, none) }],
  );
  const of = (hasTrouble: (one: (typeof known)[number]) => boolean): string =>
    listed.format(known.filter((one) => hasTrouble(one)).map(({ name }) => name));
  const own = known.flatMap(({ offered }) => {
    const model = offered.models.find(({ id }) => id === offered.own);
    return model === undefined ? [] : [realName.of(offered, model)];
  });
  const models = realName
    .inLists(known.map(({ offered }) => offered))
    .map(({ id, name }) => ({ value: id, name }));
  const efforts = known.flatMap(({ meant }) =>
    (meant.model?.efforts ?? []).map((id) => ({ value: id, name: effortName(id) })),
  );
  const [noModel, noEffort] = [
    of(({ meant }) => meant.lacks.model !== undefined),
    of(({ meant }) => meant.lacks.effort !== undefined),
  ];
  return {
    models: onlyOnce([
      { value: null, name: ownName(new Set(own)) },
      ...models,
      ...chosenAs(chosen.model, String(chosen.model)),
    ]),
    efforts: onlyOnce([
      { value: null, name: "The agent's own (default)" },
      ...efforts,
      ...chosenAs(chosen.effort, effortName(chosen.effort ?? '')),
    ]),
    modelNotes: [
      ...(noModel === '' ? [] : [`Not on ${noModel}: sessions there run on the agent's own.`]),
      ...boxes.flatMap(({ name, offered }) => (offered === undefined ? [unknownText(name)] : [])),
    ],
    effortNotes:
      noEffort === ''
        ? []
        : [`Not with this model on ${noEffort}: sessions there run with the agent's own effort.`],
  };
};
