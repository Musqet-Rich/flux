import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

import type { AgentCheck, AgentSession, AgentStart } from '../agent.ts';
import { AgentRefusedError } from '../agent-refused-error.ts';
import { claudeVersion } from './claude-version.ts';
import { testedVersions } from './tested-versions.ts';

export interface CheckClaude {
  readonly program: string;
  readonly privateFolder: string;
  readonly env: AgentStart['env'];
  readonly start: (start: AgentStart) => Promise<AgentSession>;
  readonly withinMs: number;
  readonly log: (text: string) => void;
}

// Everything Flux asks of Claude that needs no model. There is nothing to compact yet, but that it
// ends shows that Claude still tells how far it is with a message.
const askAll = async (session: AgentSession): Promise<void> => {
  await session.takeUsage();
  await session.contextSize();
  await session.cancel(randomUUID());
  await session.setModel('sonnet');
  await session.setEffort('low');
  await session.stopBackground('none');
  await session.compact('');
};

const tryOut = async ({ start, withinMs }: CheckClaude, options: AgentStart): Promise<void> => {
  const session = await start(options);
  const late = setTimeout(() => {
    void session.end();
  }, withinMs);
  try {
    await askAll(session);
  } finally {
    clearTimeout(late);
    await session.end();
  }
};

const remove = async (folder: string, log: CheckClaude['log']): Promise<void> => {
  try {
    await rm(folder, { recursive: true, force: true });
  } catch {
    log('the folder of a check could not be removed');
  }
};

// Whether the installed program does what Flux needs, found by asking it all of that. It runs in
// folders of its own with no sign-in in them, so there is nobody it could act for.
export const checkClaude = async (check: CheckClaude): Promise<AgentCheck> => {
  const env = { PATH: check.env['PATH'] ?? '' };
  const version = await claudeVersion(check.program, env);
  if (version === undefined) {
    return { usable: false, reason: 'Claude Code was not found on this box.' };
  }
  let folder: string | undefined;
  try {
    folder = await mkdtemp(join(check.privateFolder, 'check-'));
    await tryOut(check, {
      session: randomUUID(),
      folder,
      accountFolder: join(folder, 'account'),
      model: 'sonnet',
      permission: 'ask',
      agreed: { beside: [] },
      env: {
        ...env,
        HOME: folder,
        TMPDIR: folder,
        // Claude Code's own switches for "contact nobody".
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
        DISABLE_AUTOUPDATER: '1',
      },
      onEvent: () => {},
    });
    return { usable: true, version, tested: testedVersions.include(version) };
  } catch (error) {
    const what = error instanceof AgentRefusedError ? `: ${error.message}` : '';
    const reason = `Claude Code ${version} does not do all that Flux needs${what}.`;
    return { usable: false, reason };
  } finally {
    if (folder !== undefined) await remove(folder, check.log);
  }
};
