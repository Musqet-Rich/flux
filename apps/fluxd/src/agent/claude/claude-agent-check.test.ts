import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { boxOf, fakeProgram } from '../../../test/fake-program.ts';
import { tempFolder } from '../../../test/temp-folder.ts';
import type { Agent } from '../agent.ts';
import { claudeAgent } from './claude-agent.ts';

const agentWith = async (program: string, readyWithinMs: number): Promise<Agent> =>
  claudeAgent({
    program,
    box: boxOf(),
    privateFolder: await tempFolder(),
    log: () => {},
    readyWithinMs,
  });

test('the installed program is really tried', async () => {
  const agent = await agentWith(fakeProgram, 30_000);
  // The stand-in answers, but tells nothing.
  expect(await agent.check({ PATH: String(process.env['PATH']) })).toEqual({
    usable: false,
    reason:
      'Claude Code 2.1.358 does not do all that Flux needs: the agent refused: no usage given.',
    where: fakeProgram,
  });
});

test('a program that stops answering is waited for no longer than it may take', async () => {
  const program = join(await tempFolder(), 'claude');
  await writeFile(program, `#!/bin/sh\nFAKE_ANSWERS=2 exec '${fakeProgram}' "$@"\n`, {
    mode: 0o755,
  });
  const agent = await agentWith(program, 1000);
  await expect(agent.check({ PATH: String(process.env['PATH']) })).resolves.toEqual({
    usable: false,
    reason: 'Claude Code 2.1.358 does not do all that Flux needs.',
    where: program,
  });
});
