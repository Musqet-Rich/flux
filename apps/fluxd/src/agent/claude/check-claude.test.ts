import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';

import { filesIn, tempFolder } from '../../../test/temp-folder.ts';
import type { AgentCheck, AgentSession, AgentStart } from '../agent.ts';
import { AgentGoneError } from '../agent-gone-error.ts';
import { AgentRefusedError } from '../agent-refused-error.ts';
import { scriptedAgent } from '../scripted-agent.ts';
import { checkClaude } from './check-claude.ts';

interface Checked {
  readonly check: AgentCheck;
  readonly started: readonly AgentStart[];
  // Those that were ended.
  readonly ended: readonly string[];
  // What the check left in fluxd's private folder.
  readonly left: readonly string[];
  readonly logged: readonly string[];
  // The environment it was asked its version with.
  readonly env: string;
}

interface More {
  readonly env?: Record<string, string>;
  readonly isRoot?: boolean;
  // It cannot be started.
  readonly isRefused?: boolean;
}

const offers = {
  version: '2.1.358',
  models: [{ id: 'default', name: 'Default', efforts: ['low'] }],
};

const checked = async (
  says: string,
  change: (session: AgentSession, folder: string) => Partial<AgentSession> = () => ({}),
  privateName = 'private',
  { env: more = {}, isRoot = false, isRefused = false }: More = {},
): Promise<Checked> => {
  const folder = await tempFolder();
  const program = join(folder, 'claude');
  await writeFile(program, `#!/bin/sh\nenv > '${folder}/env'\necho '${says}'\n`, { mode: 0o755 });
  const privateFolder = join(folder, 'private');
  await mkdir(privateFolder);
  const [started, ended, logged]: [AgentStart[], string[], string[]] = [[], [], []];
  const agent = scriptedAgent(() => []);
  const check = await checkClaude({
    program,
    privateFolder: join(folder, privateName),
    env: { PATH: process.env['PATH'] ?? '', ANTHROPIC_API_KEY: 'hidden', ...more }, // secrets-allow: made up
    isRoot,
    start: async (start) => {
      started.push(start);
      if (isRefused) throw new AgentGoneError();
      const session = await agent.start({
        ...start,
        onEvent: ({ kind }) => {
          ended.push(kind);
        },
      });
      const usual = {
        offers,
        takeUsage: () => session.takeUsage(),
        contextSize: () => session.contextSize(),
        cancel: () => Promise.resolve(false),
        setModel: () => Promise.resolve('set'),
        setEffort: () => Promise.resolve(),
        stopBackground: () => Promise.resolve(),
        compact: () => Promise.resolve({ ok: false, reason: 'nothing to compact' }),
        end: () => session.end(),
      };
      return { ...usual, ...change(session, start.folder) } as AgentSession;
    },
    withinMs: 50,
    signal: new AbortController().signal,
    log: (text) => {
      logged.push(text);
    },
  });
  const env = await readFile(join(folder, 'env'), 'utf8');
  return { check, started, ended, logged, env, left: await filesIn(privateFolder) };
};

test('one that does all is usable, and it is said whether it was tested', async () => {
  const { check, ended, left } = await checked('2.1.358 (Claude Code)');
  expect(ended).toEqual(['exited']);
  expect(check).toEqual({ usable: true, version: '2.1.358', tested: true, offers });
  expect(left).toEqual([]);
  const later = await checked('9.0.0 (Claude Code)');
  expect(later.check).toEqual({ usable: true, version: '9.0.0', tested: false, offers });
});

test('it is tried as nobody: no sign-in, no folder of the person, and nothing is contacted', async () => {
  // What fluxd itself was started with is not handed on either.
  vi.stubEnv('OF_FLUXD', 'hidden');
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const { started, env } = await checked('2.1.358 (Claude Code)');
  expect(env).toContain('PATH=');
  expect(env).not.toContain('hidden');
  const [start] = started;
  const folder = String(start?.folder);
  expect(folder).toContain('private/check-');
  expect(start).toMatchObject({ accountFolder: join(folder, 'account'), agreed: { beside: [] } });
  // As every session is started, or what comes of that would not show here.
  expect(start?.permission).toBe('allow-all');
  expect(start?.env).toEqual({
    PATH: process.env['PATH'],
    HOME: folder,
    TMPDIR: folder,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
  });
});

test.each(['', 'claude 7', '2.1.358 (Something Else)', 'not 2.1.358 (Claude Code)'])(
  'a program that says %j is not Claude Code, and is not started',
  async (says) => {
    const { check, started } = await checked(says);
    const reason = 'The `claude` that was found on this box is another program, not Claude Code.';
    expect(check).toEqual({ usable: false, reason, where: expect.any(String) });
    expect(started).toEqual([]);
  },
);

test.each([
  'takeUsage',
  'contextSize',
  'cancel',
  'setModel',
  'setEffort',
  'stopBackground',
  'compact',
] as const)('one that refuses %s cannot be used, and it is said why', async (name) => {
  const { check, left } = await checked('2.1.358 (Claude Code)', () => ({
    [name]: () => Promise.reject(new AgentRefusedError('a part')),
  }));
  const reason = 'Claude Code 2.1.358 does not do all that Flux needs: the agent refused: a part.';
  expect(check).toEqual({ usable: false, reason, where: expect.any(String) });
  expect(left).toEqual([]);
});

test('one that never answers cannot be used, and is ended', async () => {
  const ended = Promise.withResolvers<void>();
  const { check } = await checked('2.1.358 (Claude Code)', (session) => ({
    compact: async () => {
      await ended.promise;
      throw new AgentGoneError();
    },
    end: async () => {
      ended.resolve();
      await session.end();
    },
  }));
  const reason = 'Claude Code 2.1.358 does not do all that Flux needs.';
  expect(check).toEqual({ usable: false, reason, where: expect.any(String) });
});

test('it answers without its private folder, and when it cannot tidy up', async () => {
  const none = await checked('2.1.358 (Claude Code)', undefined, 'not there');
  expect(none.check).toMatchObject({ usable: false });
  expect(none.started).toEqual([]);
  let locked = '';
  const kept = await checked('2.1.358 (Claude Code)', (_, folder) => ({
    setModel: async () => {
      locked = join(folder, 'locked');
      await mkdir(join(locked, 'in it'), { recursive: true });
      await chmod(locked, 0o500);
      return 'set';
    },
  }));
  await chmod(locked, 0o700);
  expect(kept.check).toMatchObject({ usable: true });
  expect(kept.logged).toEqual(['the folder of a check could not be removed']);
});

const good = '2.1.358 (Claude Code)';
const asRoot = /^fluxd runs as root on this box, .* Run fluxd as another user\.$/u;

test('one that does not start as root says that this is why', async () => {
  const usual = [undefined, undefined] as const;
  const root = await checked(good, ...usual, { isRoot: true, isRefused: true });
  expect(root.check).toMatchObject({ usable: false, reason: expect.stringMatching(asRoot) });
  const other = await checked(good, ...usual, { isRefused: true });
  expect(other.check).toMatchObject({ reason: expect.not.stringMatching(asRoot) });
  // It did start, so that is not it.
  const part = await checked(
    good,
    () => ({ compact: () => Promise.reject(new AgentRefusedError('a part')) }),
    undefined,
    { isRoot: true },
  );
  expect(part.check).toMatchObject({ reason: expect.stringContaining('a part') });
  const fine = await checked(good, ...usual, { isRoot: true });
  expect(fine.check).toMatchObject({ usable: true });
});

test('where root may run it, root is not the reason that it does not start', async () => {
  const env = { IS_SANDBOX: '1' };
  const as = { isRoot: true, isRefused: true, env };
  const { check } = await checked(good, undefined, undefined, as);
  expect(check).toMatchObject({ usable: false, reason: expect.not.stringMatching(asRoot) });
});

test('where root may run it, as in a container, it is tried in the same way', async () => {
  const { started, env } = await checked(good, undefined, undefined, { env: { IS_SANDBOX: '1' } });
  expect(started[0]?.env).toMatchObject({ IS_SANDBOX: '1' });
  expect(env).toContain('IS_SANDBOX=1');
});

test('one that is there and does not start is told from one that is gone', async () => {
  const folder = await tempFolder();
  const program = join(folder, 'claude');
  const ask = (): Promise<AgentCheck> =>
    checkClaude({
      program,
      privateFolder: folder,
      env: { PATH: '/usr/bin:/bin' },
      start: () => Promise.reject(new AgentGoneError()),
      withinMs: 50,
      log: () => {},
      signal: new AbortController().signal,
    });
  const gone = 'Claude Code is not where it was when fluxd started.';
  expect(await ask()).toEqual({ usable: false, reason: gone, where: program });
  const reason = 'Claude Code was found on this box, but it does not start.';
  await writeFile(program, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  expect(await ask()).toEqual({ usable: false, reason, where: program });
  await writeFile(program, '#!/nowhere/node\n');
  expect(await ask()).toEqual({ usable: false, reason, where: program });
});
