// The models of the scripted agent and what they have used, in the shapes of
// `apps/fluxd/test/fixtures/claude/models.jsonl` and `compact.jsonl`.
interface Offered {
  value: string;
  displayName: string;
  resolvedModel: string;
  supportedEffortLevels: readonly string[];
}

const efforts = ['low', 'medium', 'high'];
const offered = (value: string, displayName: string, resolvedModel: string): Offered => ({
  value,
  displayName,
  resolvedModel,
  supportedEffortLevels: efforts,
});
const models = [
  offered('default', 'Default (recommended)', 'claude-made-up-1'),
  offered('small', 'Small', 'claude-made-up-small-1'),
];

const resolved = (name: string): string =>
  models.find(({ value }) => value === name)?.resolvedModel ?? name;

interface Used {
  inputTokens: number;
  outputTokens: number;
  costUSD: number;
  contextWindow: number;
  costBasis: 'list';
}

export interface ScriptedModel {
  // What it says that it has, when it is started.
  offers: object;
  now: () => string;
  set: (name: string) => object;
  // One answer, for two cents.
  use: () => void;
  used: () => Readonly<Record<string, Used>>;
  size: () => object;
  // Gives the sizes before and after.
  compact: () => object;
}

export const scriptedModel = (first: string): ScriptedModel => {
  let now = resolved(first);
  let held = 1000;
  const used: Record<string, Used> = {};
  return {
    offers: { claude_code_version: '2.1.358', models },
    now: () => now,
    set: (name) => {
      now = resolved(name);
      return { model: now };
    },
    use: () => {
      held += 1000;
      const before = used[now] ?? { inputTokens: 0, outputTokens: 0, costUSD: 0 };
      used[now] = {
        inputTokens: before.inputTokens + 1000,
        outputTokens: before.outputTokens + 5,
        costUSD: before.costUSD + 0.02,
        contextWindow: 200_000,
        costBasis: 'list',
      };
    },
    used: () => used,
    size: () => ({ model: now, totalTokens: held, maxTokens: 200_000 }),
    compact: () => {
      const before = held;
      held = 500;
      return { trigger: 'manual', pre_tokens: before, post_tokens: held };
    },
  };
};
