import { commands } from '@flux/protocol';

import type { Bench } from './bench.ts';
import type { CheckApp } from './check-app.ts';
import { must } from './must.ts';

// Opens a session in the folder that the bench gives, and gives its name.
export const inChangedRepo = async (
  app: CheckApp,
  { box, agent, changed }: Bench,
): Promise<string> => {
  must(changed !== undefined, 'the bench has a repo in which something has changed');
  const repo = { box, folder: await changed() };
  const args = { agent, title: 'Changes', message: { text: 'Hello' }, repo };
  const { answer } = await app.result(await app.command(box, 'session.open', args));
  must(commands.isAnswer('session.open', answer), 'a session opens in a repo of the box');
  return answer.session;
};
