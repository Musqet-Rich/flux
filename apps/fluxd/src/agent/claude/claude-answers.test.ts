import { expect, test } from 'vitest';

import { pretendClaude } from '../../../test/pretend-claude.ts';
import { AgentRefusedError } from '../agent-refused-error.ts';

test('an answer that tells nothing is no answer', async () => {
  const claude = pretendClaude();
  claude.answers['get_usage'] = () => ({ session: {} });
  claude.answers['cancel_async_message'] = () => ({});
  await expect(claude.session.takeUsage()).rejects.toThrow(AgentRefusedError);
  await expect(claude.session.cancel('a')).rejects.toThrow(AgentRefusedError);
  // A session can do without it.
  await expect(claude.session.ready(() => Promise.resolve())).resolves.toBeUndefined();
});
