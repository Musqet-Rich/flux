import { expect, test } from 'vitest';

import { pretendClaude } from '../../../test/pretend-claude.ts';
import { compactMargin } from './compact-margin.ts';

test('the most it can compact at is told once the window of the model is known', async () => {
  const compacts = { givenWindow: 233_000, margin: compactMargin() };
  const claude = pretendClaude({ compacts });
  const size = { totalTokens: 500, isAutoCompactEnabled: true };
  // As large as Flux set it, so the model may have more.
  claude.answers['get_context_usage'] = () => ({ ...size, maxTokens: 233_000 });
  await expect(claude.session.contextSize()).resolves.not.toHaveProperty('compactsAtMost');
  claude.answers['get_context_usage'] = () => ({ ...size, maxTokens: 150_000 });
  await expect(claude.session.contextSize()).resolves.toMatchObject({ compactsAtMost: 117_000 });
});

test('where it says that it compacts holds for the next one that is started', async () => {
  const compacts = { givenWindow: 233_000, margin: compactMargin() };
  const claude = pretendClaude({ compacts });
  const says = async (maxTokens: unknown, autoCompactThreshold: unknown): Promise<number> => {
    const size = { totalTokens: 500, isAutoCompactEnabled: true };
    claude.answers['get_context_usage'] = () => ({ ...size, maxTokens, autoCompactThreshold });
    await Promise.allSettled([claude.session.contextSize()]);
    return compacts.margin.below();
  };
  expect(await says(233_000, 190_000)).toBe(43_000);
  // None of these can be how far below its window it compacts.
  expect(await says(233_000, 233_000)).toBe(43_000);
  expect(await says(233_000, 240_000)).toBe(43_000);
  expect(await says(1_000_000, 200_000)).toBe(43_000);
  expect(await says(233_000, 'most')).toBe(43_000);
  expect(await says('all', 200_000)).toBe(43_000);
});
