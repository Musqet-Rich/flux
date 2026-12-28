import { homedir } from 'node:os';
import { join } from 'node:path';

import type { AgentStart } from '../agent.ts';
import { type ClaudeProcess, claudeProcess } from './claude-process.ts';
import { holdSignIn } from './hold-sign-in.ts';
import { settingsFile } from './settings-file.ts';
import { undocumented } from './undocumented.ts';

export interface StartClaude {
  readonly program: string;
  readonly start: AgentStart;
  // Random, kept by this box and never shared. See `describeAddress`.
  readonly boxKey: Uint8Array;
  readonly onMessage: (message: Readonly<Record<string, unknown>>) => void;
  readonly log: (text: string) => void;
}

export interface StartedClaude {
  readonly process: ClaudeProcess;
  // To be called once Claude has answered anything: by then it has read its settings.
  readonly settingsRead: () => Promise<void>;
}

// Claude compacts this far below the window it is given. It is Claude's own number.
const belowWindow = 33_000;

// The one place that starts Claude, so that it never runs without the held settings. Starting it
// already contacts servers with the sign-in found, so the person must have agreed to that before.
export const startClaude = async ({
  program,
  start,
  boxKey,
  onMessage,
  log,
}: StartClaude): Promise<StartedClaude> => {
  const { accountFolder, compactAt, effort, folder, model, permission, resume } = start;
  const person = join(
    accountFolder ?? join(start.env['HOME'] ?? homedir(), '.claude'),
    'settings.json',
  );
  const held = await holdSignIn(start, { person, boxKey });
  if (held.leftOut.length > 0) log(`started without ${held.leftOut.join(', ')}`);
  const settings = await settingsFile({
    ...held.settings,
    // Claude deletes histories after 30 days unless told otherwise. This is the longest.
    cleanupPeriodDays: 36_500,
    autoCompactEnabled: true,
    ...(compactAt !== undefined && { autoCompactWindow: compactAt + belowWindow }),
  });
  const args = [
    '-p',
    '--input-format=stream-json',
    '--output-format=stream-json',
    '--verbose',
    '--include-partial-messages',
    '--replay-user-messages',
    `--settings=${settings.path}`,
    // With `=`, so that a value can never be read as another option.
    `--model=${model}`,
    ...(effort === undefined ? [] : [`--effort=${effort}`]),
    ...(resume === undefined ? [] : [`--resume=${resume}`]),
    ...(permission === 'allow-all'
      ? ['--dangerously-skip-permissions']
      : ['--permission-mode', 'default', ...undocumented.askOnStream]),
  ];
  const process = claudeProcess({ program, args, folder, env: held.env, onMessage, log });
  // Whatever happens, the file does not outlive the process.
  void process.gone.then(settings.remove);
  return { process, settingsRead: settings.remove };
};
