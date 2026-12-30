import type { AgentOffers } from '../agent.ts';
import { list } from '../list.ts';
import { record } from '../record.ts';

type Models = AgentOffers['models'];

export interface PiModel {
  // The name of the provider and the model's own, as Pi takes and shows them.
  readonly id: string;
  readonly name: string;
  readonly efforts: readonly string[];
  readonly window?: number;
}

const levels = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
// Pi has these only with a model that says so.
const rare = new Set(['xhigh', 'max']);

// As Pi goes by: it would take any other without a word, and use the nearest.
const effortsOf = ({
  reasoning,
  thinkingLevelMap,
}: Readonly<Record<string, unknown>>): string[] => {
  if (reasoning !== true) return [];
  const map = record(thinkingLevelMap);
  return levels.filter(
    (level) => map[level] !== null && (!rare.has(level) || map[level] !== undefined),
  );
};

// One model as Pi tells of it, or nothing if there is none: without a sign-in it names one that it
// calls unknown.
const read = (value: unknown): PiModel | undefined => {
  const model = record(value);
  const { provider, id, name, contextWindow: window } = model;
  if (typeof provider !== 'string' || typeof id !== 'string' || provider === 'unknown') {
    return undefined;
  }
  return {
    id: `${provider}/${id}`,
    name: typeof name === 'string' ? name : id,
    efforts: effortsOf(model),
    ...(typeof window === 'number' && window > 0 && { window }),
  };
};

const readAll = (answer: Readonly<Record<string, unknown>>): readonly PiModel[] =>
  list(answer['models']).flatMap((one) => read(one) ?? []);

// The same name can come from two providers, so the provider stands beside it.
const offered = (models: readonly PiModel[], own: string | undefined): Models => {
  const all = models.map(({ id, name, efforts }) => ({
    id,
    name,
    about: id.slice(0, id.indexOf('/')),
    runs: id,
    efforts: [...efforts],
  }));
  const its = all.find(({ id }) => id === own);
  return its ? [{ ...its, id: piModels.own, name: 'Default', about: its.name }, ...all] : all;
};

export const piModels = {
  // Stands for the one that the person has set in Pi.
  own: 'default',
  read,
  readAll,
  offered,
  // As `set_model` takes it. The model's own name can have a slash as well.
  parts: (id: string): { readonly provider: string; readonly modelId: string } => ({
    provider: id.slice(0, id.indexOf('/')),
    modelId: id.slice(id.indexOf('/') + 1),
  }),
};
