import type { AnswerAndPushOptions, AnsweredAndPushed } from './answer-and-push.ts';
import { answerAndPush } from './answer-and-push.ts';
import type { ShellDesk, ShellDeskOptions } from './shell/shell-desk.ts';
import { shellDesk } from './shell/shell-desk.ts';

export type AnswerWithShellOptions = Omit<AnswerAndPushOptions, 'hasCommand'> & ShellDeskOptions;

export interface AnsweredWithShell extends AnsweredAndPushed, Pick<ShellDesk, 'hasCommand'> {
  // Ends those that still run.
  endCommands: () => void;
}

// What the apps get of this box, and the commands that they run on it.
export const answerWithShell = ({
  pairs,
  ...options
}: AnswerWithShellOptions): AnsweredWithShell => {
  const { asks, hasCommand, close: endCommands } = shellDesk(options);
  const answered = answerAndPush({
    ...options,
    hasCommand,
    pairs: (line) => {
      const { methods, gone } = pairs(line);
      return { methods: { ...methods, ...asks(line.id) }, gone };
    },
  });
  return { ...answered, hasCommand, endCommands };
};
