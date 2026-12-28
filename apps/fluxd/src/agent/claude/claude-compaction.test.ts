import { expect, test } from 'vitest';

import { claudeCompaction } from './claude-compaction.ts';

const sizes = (before: number): object => ({
  compact_metadata: { pre_tokens: before, post_tokens: 1 },
});

test('what is heard later does not undo the first sizes', async () => {
  const compaction = claudeCompaction('c');
  compaction.hear({ ...sizes(900) });
  compaction.hear({ ...sizes(5) });
  compaction.finish('');
  await expect(compaction.result).resolves.toEqual({ ok: true, before: 900, after: 1 });
});

test('the first error is the reason, and there always is one', async () => {
  const compaction = claudeCompaction('c');
  compaction.hear({ compact_error: 'overloaded' });
  compaction.hear({ compact_error: 'later' });
  compaction.finish('other');
  await expect(compaction.result).resolves.toEqual({ ok: false, reason: 'overloaded' });
  const silent = claudeCompaction('c');
  silent.finish('');
  await expect(silent.result).resolves.toEqual({ ok: false, reason: 'it gave no reason' });
});
