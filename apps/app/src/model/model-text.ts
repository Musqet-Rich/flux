import type { OfferedAgent, OfferedModel } from '@flux/protocol';

import type { Meant, ModelChoice } from './offered-models.ts';

const agents: ReadonlyMap<string, string> = new Map([
  ['claude', 'Claude Code'],
  ['pi', 'Pi'],
]);

// Only of one that this app knows.
const knownAgent = (agent: string): string | undefined => agents.get(agent);

const agentName = (agent: string): string => knownAgent(agent) ?? agent;

const effortName = (effort: string): string => effort.charAt(0).toUpperCase() + effort.slice(1);

// The model behind an answer, by the name it is offered under. More than one can have the same
// behind it, and then only its full name is sure.
const answeredName = (offered: OfferedAgent | undefined, full: string): string => {
  const found = offered?.models.filter(({ runs }) => runs === full) ?? [];
  const [one] = found;
  return one === undefined || found.length > 1 ? full : one.name;
};

// Before the first answer too, so that its line is there.
const lastAnswer = (name: string | undefined): string =>
  name === undefined
    ? 'The model that answers is named here after each answer.'
    : `The last answer came from ${name}.`;

// Claude Code calls its own "Default", which is also in the list by that name, as one to choose.
const isCalledDefault = (name: string): boolean => /^default\b/iu.test(name);

const defaultModel = ({ model }: Meant): string => {
  const name = model?.name ?? 'as your box has it';
  return `Default: ${isCalledDefault(name) ? "the agent's own" : name}`;
};

const defaultEffort = ({ effort }: Meant): string =>
  effort === null ? "Default: the agent's own" : `Default: ${effortName(effort)}`;

// What was chosen and is not there, and what is done about it.
const lackText = ({ model, lacks }: Meant, box: string): string | undefined => {
  const parts = [
    lacks.model === undefined
      ? undefined
      : `${box} does not have the model ${lacks.model}, so it runs on the agent's own.`,
    lacks.effort === undefined || model === undefined
      ? undefined
      : `${model.name} does not have the effort ${lacks.effort}, so it runs with its own.`,
  ].filter((part) => part !== undefined);
  return parts.length === 0 ? undefined : parts.join(' ');
};

// What was chosen for a new session, on another box or with another model, and is not here.
const lostText = (
  { model, effort }: Partial<ModelChoice>,
  meant: OfferedModel | undefined,
  box: string,
): string | undefined => {
  const parts = [
    ...(typeof model === 'string'
      ? [`${box} does not have the model ${model}, so it starts with the default.`]
      : []),
    ...(typeof effort === 'string'
      ? [
          `${meant?.name ?? box} does not have the effort ${effortName(effort)}, so it starts with the default.`,
        ]
      : []),
  ];
  return parts.length === 0 ? undefined : parts.join(' ');
};

const unknownText = (box: string): string =>
  `${box} has not said which models it has, so there is none to choose.`;

const noEfforts = ({ name }: OfferedModel): string => `${name} has no efforts to choose from.`;

// Why an agent cannot be used, as its box says it, and what to do. `box`: missing where only that one is
// meant.
const troubleText = (trouble: string | undefined, of?: { agent: string; box: string }): string =>
  [
    of && `${agentName(of.agent)} on ${of.box} cannot be used.`,
    trouble,
    'Mend it there, or update it if it is too old.',
  ]
    .filter((part) => part !== undefined)
    .join(' ');

export const modelText = {
  agentName,
  knownAgent,
  effortName,
  answeredName,
  lastAnswer,
  isCalledDefault,
  defaultModel,
  defaultEffort,
  lackText,
  lostText,
  unknownText,
  noEfforts,
  troubleText,
};
