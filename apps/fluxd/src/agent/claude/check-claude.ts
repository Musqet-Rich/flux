import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

import type { AgentCheck, AgentSession, AgentStart } from '../agent.ts';
import { AgentRefusedError } from '../agent-refused-error.ts';
import { type ClaudeVersion, claudeVersion } from './claude-version.ts';
import { testedVersions } from './tested-versions.ts';
import { undocumented } from './undocumented.ts';

export interface CheckClaude {
  readonly program: string;
  readonly privateFolder: string;
  readonly env: AgentStart['env'];
  readonly start: (start: AgentStart) => Promise<AgentSession>;
  readonly withinMs: number;
  readonly log: (text: string) => void;
  // Gives it up at once.
  readonly signal: AbortSignal;
  readonly isRoot?: boolean;
}

// Everything Flux asks of Claude that needs no model. There is nothing to compact yet, but that it
// ends shows that Claude still tells how far it is with a message.
const askAll = async (session: AgentSession): Promise<void> => {
  await session.takeUsage();
  await session.contextSize();
  await session.cancel(randomUUID());
  await session.setModel('sonnet');
  await session.setEffort('low');
  await session.setEffort(null);
  await session.stopBackground('none');
  await session.compact('');
};

const tryOut = async (
  session: AgentSession,
  { withinMs, signal }: Pick<CheckClaude, 'withinMs' | 'signal'>,
): Promise<void> => {
  const end = (): void => {
    void session.end();
  };
  const late = setTimeout(end, withinMs);
  signal.addEventListener('abort', end);
  try {
    // It may have come while the session started.
    signal.throwIfAborted();
    await askAll(session);
  } finally {
    clearTimeout(late);
    signal.removeEventListener('abort', end);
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

const noVersion = (
  not: Extract<ClaudeVersion, { not: unknown }>['not'],
  program: string,
): string => {
  if (!existsSync(program)) return 'Claude Code is not where it was when fluxd started.';
  return not === 'running'
    ? 'Claude Code was found on this box, but it does not start.'
    : 'The `claude` that was found on this box is another program, not Claude Code.';
};

const asRoot =
  'fluxd runs as root on this box, and Claude Code does not start as root with everything allowed. Run fluxd as another user.';

// It could not even be started, which is all that root changes, or it lacks a part.
const reasonOf = (error: unknown, version: string, isRefusedRoot: boolean): string => {
  if (isRefusedRoot) return asRoot;
  const what = error instanceof AgentRefusedError ? `: ${error.message}` : '';
  return `Claude Code ${version} does not do all that Flux needs${what}.`;
};

// The way sessions start it, but as nobody.
const startOf = (folder: string, env: AgentStart['env']): AgentStart => ({
  session: randomUUID(),
  folder,
  accountFolder: join(folder, 'account'),
  model: 'sonnet',
  permission: 'allow-all',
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

// Whether the installed program does what Flux needs, found by asking it all of that. It runs in
// folders of its own with no sign-in in them, so there is nobody it could act for.
export const checkClaude = async (check: CheckClaude): Promise<AgentCheck> => {
  const { program, signal, isRoot = process.getuid?.() === 0 } = check;
  const mayRoot = check.env[undocumented.rootMay];
  const env = {
    PATH: check.env['PATH'] ?? '',
    ...(mayRoot !== undefined && { [undocumented.rootMay]: mayRoot }),
  };
  const asked = await claudeVersion(program, { env, signal });
  if ('not' in asked) {
    return { usable: false, reason: noVersion(asked.not, program), where: program };
  }
  const { version } = asked;
  let folder: string | undefined;
  let session: AgentSession | undefined;
  try {
    folder = await mkdtemp(join(check.privateFolder, 'check-'));
    session = await check.start(startOf(folder, env));
    await tryOut(session, check);
    return {
      usable: true,
      version,
      tested: testedVersions.include(version),
      offers: session.offers,
    };
  } catch (error) {
    const reason = reasonOf(
      error,
      version,
      isRoot && mayRoot !== '1' && folder !== undefined && !session,
    );
    return { usable: false, reason, where: program };
  } finally {
    if (folder !== undefined) await remove(folder, check.log);
  }
};
