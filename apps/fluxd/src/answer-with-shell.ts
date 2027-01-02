import type { AnswerAndPushOptions, AnsweredAndPushed } from './answer-and-push.ts';
import { answerAndPush } from './answer-and-push.ts';
import type { ShellDesk, ShellDeskOptions } from './shell/shell-desk.ts';
import { shellDesk } from './shell/shell-desk.ts';
import type { SignInDeskOptions } from './sign-in/sign-in-desk.ts';
import { SignInDesk } from './sign-in/sign-in-desk.ts';

export type AnswerWithShellOptions = Omit<AnswerAndPushOptions, 'hasCommand'> &
  Omit<ShellDeskOptions, 'limits'> &
  Omit<SignInDeskOptions, 'limits'>;

export interface AnsweredWithShell extends AnsweredAndPushed, Pick<ShellDesk, 'hasCommand'> {
  // Ends those that still run, and a sign-in that waits.
  endCommands: () => Promise<void>;
}

// What the apps get of this box, the commands that they run on it, and signing in there.
export const answerWithShell = ({
  pairs,
  ...options
}: AnswerWithShellOptions): AnsweredWithShell => {
  const shell = shellDesk(options);
  const signIn = new SignInDesk(options);
  const { hasCommand } = shell;
  const answered = answerAndPush({
    ...options,
    hasCommand,
    pairs: (line) => {
      const { methods, gone } = pairs(line);
      return { methods: { ...methods, ...shell.asks(line.id), ...signIn.asks(line.id) }, gone };
    },
  });
  return {
    ...answered,
    hasCommand,
    endCommands: async () => {
      shell.close();
      await signIn.close();
    },
  };
};
