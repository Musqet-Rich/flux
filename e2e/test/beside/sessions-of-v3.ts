import type { Page } from '../page.ts';
import type { LeftProgram } from './left-program.ts';
import { leftProgram } from './left-program.ts';

export interface SessionsOfV3 {
  // Has a new session answer this.
  readonly works: (text: string) => Promise<void>;
  // Has the agent of a new session start a program that goes on by itself, in a turn that is not over.
  readonly leavesOne: () => Promise<LeftProgram>;
}

// Without a repo, so nothing is needed of the git of the user.
export const sessionsOfV3 = (page: Page): SessionsOfV3 => {
  const begins = async (text: string, until: string): Promise<void> => {
    await page.press('New');
    await page.write('Message', text);
    await page.press('Start');
    await page.shows(until);
  };
  return {
    works: (text) => begins(text, `re: ${text}`),
    leavesOne: async () => {
      await begins('leave a program', 'which goes on');
      const said = (await page.texts('.ag', 1)).join('\n');
      return leftProgram(/begun: process (\d+),/u.exec(said)?.[1] ?? '');
    },
  };
};
