import type { AnswersOptions } from './answers.ts';
import { Answers } from './answers.ts';

export type AnsweredApps = Pick<Answers, 'serve' | 'live' | 'hasApp'>;

// `Answers` beside sessions that run. What these show comes a moment later than they show it, so
// what the log tells of has to come a moment later too: otherwise a finished piece of text would be
// at the app before the last letters of it, and these would be taken for the next piece. Once all that
// is shown meanwhile is told: an agent can write several pieces at once, and the first look at the log
// finds them all.
export const answerApps = (options: AnswersOptions): AnsweredApps => {
  const store: AnswersOptions['store'] = {
    ...options.store,
    watch: (listener) =>
      options.store.watch((change) => {
        setImmediate(() => {
          listener(change);
        });
      }),
  };
  return new Answers({ ...options, store });
};
