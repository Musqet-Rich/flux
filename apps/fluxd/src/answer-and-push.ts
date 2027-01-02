import type { AnsweredApps } from './answers/answer-apps.ts';
import { answerApps } from './answers/answer-apps.ts';
import type { AnswersOptions } from './answers/answers.ts';
import type { AppPairing } from './answers/app-pairing.ts';
import type { MemberLine } from './connection/member-line.ts';
import type { PushesOptions } from './push/pushes.ts';
import { pushes } from './push/pushes.ts';

export interface AnswerAndPushOptions extends Omit<AnswersOptions, 'more'>, PushesOptions {
  // What an app can do about new members, on its line.
  pairs: (line: MemberLine) => AppPairing;
}

export interface AnsweredAndPushed extends AnsweredApps {
  close: () => Promise<void>;
}

// What the apps get of this box: while they are connected, and as notifications while they are not.
export const answerAndPush = ({
  folder,
  pushParts,
  pairs,
  ...options
}: AnswerAndPushOptions): AnsweredAndPushed => {
  const { asked, close } = pushes({ ...options, folder, pushParts });
  const { serve, live, hasApp } = answerApps({
    ...options,
    more: (line) => {
      const { methods, gone } = pairs(line);
      return { methods: { ...methods, ...asked(line.id) }, gone };
    },
  });
  return { serve, live, hasApp, close };
};
