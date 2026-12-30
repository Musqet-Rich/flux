import { findProgram } from '../find-program.ts';
import { type Ran, runProgram } from '../repos/run-program.ts';
import { type GithubAnswer, pullRequestAnswer } from './pull-request-answer.ts';
import { pullRequestQuestion } from './pull-request-question.ts';

// `limited`: it was asked too much, by whomever.
export type NoAnswer = 'no_program' | 'signed_out' | 'limited' | 'no_answer';

export interface Github {
  // What it says of these pull requests now, at most `most` of them. Never rejects.
  readonly ask: (ids: readonly string[]) => Promise<GithubAnswer | NoAnswer>;
  // Ends all that runs, and lets nothing start any more.
  readonly close: () => void;
}

export interface GithubOptions {
  // Of the person: `gh` signs in as it does in a terminal. Flux never sees with what.
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly home: string;
}

const within = 30_000;

// It may not ask, nor look for a newer one of itself, and what it says is read by a program.
const unasked = {
  GH_PROMPT_DISABLED: '1',
  GH_NO_UPDATE_NOTIFIER: '1',
  GH_NO_EXTENSION_UPDATE_NOTIFIER: '1',
  GH_PAGER: '',
  NO_COLOR: '1',
};

// How `gh` ends if nobody is signed in.
const notSignedIn = 4;

// What it says is only looked at here, and never passed on: nobody knows what is in it.
const whyNot = ({ how, code, said, output }: Ran): NoAnswer => {
  if (how === 'missing') return 'no_program';
  const all = `${said}\n${output}`;
  if (code === notSignedIn || /bad credentials|HTTP 401|gh auth login/iu.test(all)) {
    return 'signed_out';
  }
  return /rate limit|abuse/iu.test(all) ? 'limited' : 'no_answer';
};

// The one place that asks GitHub, through the person's own `gh`.
export const openGithub = ({ env: given, home }: GithubOptions): Github => {
  const env = Object.fromEntries(
    Object.entries({ ...given, ...unasked }).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, value]],
    ),
  );
  const ending = new AbortController();
  return {
    ask: async (ids) => {
      const program = findProgram('gh', env['PATH']);
      if (program === undefined) return 'no_program';
      const query = `query=${pullRequestQuestion(ids)}`;
      const args = ['api', 'graphql', '--hostname', 'github.com', '-f', query];
      const ran = await runProgram(program, args, {
        folder: home,
        env,
        within,
        signal: ending.signal,
      });
      // It counts one that is gone as a failure, and still gives the answer about the others. One that
      // says nothing about any of them is none.
      const answer = pullRequestAnswer(ran.output, ids);
      return answer && answer.seen.size + answer.refused.size > 0 ? answer : whyNot(ran);
    },
    close: () => {
      ending.abort();
    },
  };
};
