import { expect, test } from 'vitest';

import { aFile, putFile } from '../../test/a-file.ts';
import { handRepos } from '../../test/hand-repos.ts';
import { rounds } from '../../test/rounds.ts';
import { runningBox } from '../../test/running-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const repo = { remote: 'example.invalid/team/web' };

test('"Try again" hands over the first message and no "carry on", also if its file is late', async () => {
  const { repos, asked, made, failed } = handRepos();
  const given: string[] = [];
  const agent = scriptedAgent((messages) => {
    given.push(...messages.map(({ text }) => text));
    return [];
  });
  const box = await runningBox(agent, { repos });
  const file = aFile('abc');
  const message = { text: 'hello', attachments: [file.named] };
  const { session } = box.open('hello', { repo, message });
  await box.until(() => asked.length === 1);
  failed();
  await box.until(() => box.state(session)?.doing === 'none');
  box.command('session.continue', {}, { to: session });
  expect(box.queue(session).map(({ from }) => from)).toEqual(['operator']);
  await box.until(() => asked.length === 2);
  made('/a/worktree');
  await box.until(() => box.state(session)?.doing === 'none');
  // Also asked once more, with the folder there and the file still on its way.
  box.command('session.continue', {}, { to: session });
  await rounds(50);
  expect(given).toEqual([]);
  putFile(box.attachments, file);
  box.sessions.look();
  await box.turns(session, 1);
  expect(given).toEqual([expect.stringMatching(/^hello/u)]);
});
