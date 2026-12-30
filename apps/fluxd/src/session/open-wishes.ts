import type { CommandArgs, OfferedModel, TeamRole } from '@flux/protocol';
import { ids, teamRole, titleOf } from '@flux/protocol';

import type { ToolPlace } from './flux-tool.ts';
import { oneLine } from './one-line.ts';
import { quotedName } from './quoted-name.ts';

type Input = Readonly<Record<string, unknown>>;
type Wishes = Pick<CommandArgs['session.open'], 'agent' | 'title' | 'message' | 'model' | 'effort'>;

// What the operator's own form starts with.
const usual = 'claude';

const noMessage =
  'The first message is missing. Say in "message" all that the session needs, as it knows nothing of yours.';

const listOf = (names: readonly string[]): string => names.map((one) => quotedName(one)).join(', ');

const wordOf = (field: string): string =>
  `"${field}" could not be read. Give it as text, or leave it out.`;

const isWord = (value: unknown): value is string | undefined =>
  value === undefined || (typeof value === 'string' && value.trim() !== '');

// What the agent of this kind lists. Nothing if this box does not know yet.
const modelsOf = ({ box, store }: ToolPlace, agent: string): readonly OfferedModel[] =>
  store
    .values('box.info')
    .find(({ log }) => ids.boxOf(log) === box)
    ?.body.agents?.find(({ id }) => id === agent)?.models ?? [];

// One that is not listed would be left out in silence when the session starts.
const whyNotListed = (
  models: readonly OfferedModel[],
  model: string | undefined,
  effort: string | undefined,
): string | undefined => {
  if (models.length === 0) return undefined;
  const meant = model === undefined ? models : models.filter(({ id }) => id === model);
  if (meant.length === 0) {
    return `That model is not one of this agent's. It has: ${listOf(models.map(({ id }) => id))}.`;
  }
  const efforts = [...new Set(meant.flatMap((one) => one.efforts))];
  if (effort === undefined || efforts.includes(effort)) return undefined;
  return efforts.length === 0
    ? 'That model has no effort to choose. Leave it out.'
    : `That effort is not one it has. It has: ${listOf(efforts)}.`;
};

const whyNotAgent = ({ agents }: ToolPlace, agent: string, role: TeamRole): string | undefined => {
  const able = agents.filter((one) => teamRole.mayHold(one, role));
  return able.includes(agent)
    ? undefined
    : `An agent of that kind cannot be opened here for this. These can: ${listOf(able)}.`;
};

// What a manager wants of a session that it opens, for one with this role. A text says what is wrong.
export const openWishes = (place: ToolPlace, role: TeamRole, input: Input): Wishes | string => {
  const { message, title, agent, model, effort } = Object.fromEntries(
    Object.entries(input).map(([name, value]) => [name, value ?? undefined]),
  );
  if (typeof message !== 'string' || message.trim() === '') return noMessage;
  if (!isWord(title)) return wordOf('title');
  if (!isWord(agent)) return wordOf('agent');
  if (!isWord(model)) return wordOf('model');
  if (!isWord(effort)) return wordOf('effort');
  const kind = agent ?? usual;
  const why = whyNotAgent(place, kind, role) ?? whyNotListed(modelsOf(place, kind), model, effort);
  if (why !== undefined) return why;
  return {
    agent: kind,
    title: title === undefined ? titleOf(message) : oneLine(title).replaceAll(/\p{Cc}/gu, ' '),
    message: { text: message },
    ...(model !== undefined && { model }),
    ...(effort !== undefined && { effort }),
  };
};
