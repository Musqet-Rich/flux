import type { AgentStart } from '../agent.ts';
import { SignInChangedError } from '../sign-in-changed-error.ts';
import type { Box } from './box.ts';
import { commandsWithoutEmpty } from './commands-without-empty.ts';
import { type JsonProcess, jsonProcess } from '../json-process.ts';
import { holdSignIn } from './hold-sign-in.ts';
import { settingsFile } from './settings-file.ts';
import { undocumented } from './undocumented.ts';

export interface StartClaude {
  readonly program: string;
  readonly start: AgentStart;
  readonly box: Box;
  // See `privateFolder`.
  readonly privateFolder: string;
  // Nothing will be sent, so managed settings cannot make anyone pay.
  readonly asNobody?: boolean;
  // The window that it is to go by, which says when it compacts by itself.
  readonly window?: number | undefined;
  readonly onMessage: (message: Readonly<Record<string, unknown>>) => void;
  readonly log: (text: string) => void;
}

export interface StartedClaude {
  readonly process: JsonProcess;
  // To be called once Claude has answered anything: by then it has read its settings.
  readonly settingsRead: () => Promise<void>;
}

// The one place that starts Claude, so that it never runs without the held settings. Starting it
// already contacts servers with the sign-in found, so the person must have agreed to that before.
export const startClaude = async ({
  program,
  start,
  box,
  privateFolder,
  asNobody = false,
  window,
  onMessage,
  log,
}: StartClaude): Promise<StartedClaude> => {
  const { effort, folder, model, permission, resume = false, session, tools } = start;
  const held = await holdSignIn(start, box);
  const [notHeld] = held.notHeld;
  if (notHeld !== undefined && !asNobody) throw new SignInChangedError(notHeld);
  if (held.leftOut.length > 0) log(`started without ${held.leftOut.join(', ')}`);
  const settings = await settingsFile(
    {
      ...held.settings,
      // Claude deletes histories after 30 days unless told otherwise. This is the longest.
      cleanupPeriodDays: 36_500,
      autoCompactEnabled: true,
      hooks: commandsWithoutEmpty(held.settings.env),
      ...(window !== undefined && { autoCompactWindow: window }),
    },
    privateFolder,
  );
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
    ...(tools ? [undocumented.toolServer.option] : []),
    resume ? `--resume=${session}` : `--session-id=${session}`,
    ...(permission === 'allow-all'
      ? ['--dangerously-skip-permissions']
      : ['--permission-mode', 'default', ...undocumented.askOnStream]),
  ];
  const process = jsonProcess({ program, args, folder, env: held.env, onMessage, log });
  // Whatever happens, the file does not outlive the process.
  void process.gone.then(settings.remove);
  return { process, settingsRead: settings.remove };
};
