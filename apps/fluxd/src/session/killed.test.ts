import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { type FileAgent, fileAgent } from '../../test/file-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { tempFolder } from '../../test/temp-folder.ts';

const program = fileURLToPath(new URL('../../test/session-until-killed.ts', import.meta.url));

type When = 'before' | 'after';

// Runs a session until it is killed at this write.
const killed = async (folder: string, write: number, when: When): Promise<void> => {
  const args = [program, folder, String(write), when];
  const child = spawn(process.execPath, args, { stdio: 'inherit' });
  await once(child, 'exit');
  expect(child.signalCode).toBe('SIGKILL');
};

interface Again {
  readonly box: RunningBox;
  readonly agent: FileAgent;
  readonly session: string;
}

const isAtRest = (box: RunningBox, session: string): boolean =>
  box.state(session)?.doing === 'none' && box.queue(session).length === 0;

// Starts it again on the same log, until nothing is left to do.
const again = async (folder: string): Promise<Again> => {
  const agent = fileAgent(folder, () => [{ do: 'say', text: 'Again.' }]);
  const box = await runningBox(agent.agent, { in: folder });
  const { session = '' } = box.store.values('session.state')[0] ?? {};
  await box.until(() => isAtRest(box, session));
  return { box, agent, session };
};

// What the chat shows, in order: who spoke, and how each turn ended.
const chat = ({ box, session }: Again): string[] => {
  const page = box.store.page({ session, seen: {} }) as { entries: string[] };
  return page.entries
    .map((text) => JSON.parse(text) as { kind: string; body: Record<string, unknown> })
    .filter(({ kind }) => ['msg.user', 'msg.agent', 'turn.ended'].includes(kind))
    .map(({ body }) => String(body['how'] ?? body['from'] ?? body['text']));
};

const answered = ['operator', 'Again.', 'finished'];
const carriedOn = ['cut', 'flux', 'Again.', 'finished'];
const whole = ['operator', 'I begin.', 'I am done.', 'finished'];

test.each<[number, When, string, string[]]>([
  [1, 'after', 'the session is opened', answered],
  [2, 'before', 'the message is given', answered],
  [2, 'after', 'the message is given', ['operator', 'cut', ...answered]],
  [3, 'before', 'the first words', ['operator', ...carriedOn]],
  [3, 'after', 'the first words', ['operator', 'I begin.', ...carriedOn]],
  [4, 'after', 'the last words', ['operator', 'I begin.', 'I am done.', ...carriedOn]],
  [5, 'after', 'the end of the turn', whole],
  [6, 'after', 'the size of the context', whole],
])('killed at write %i, %s %s: the message is read exactly once', async (write, when, _, shown) => {
  const folder = await tempFolder();
  await killed(folder, write, when);
  const now = await again(folder);
  expect(now.agent.read().filter((text) => text === 'hello')).toHaveLength(1);
  expect(chat(now)).toEqual(shown);
  const ends = now.box.bodies('turn.ended', now.session);
  const [first] = now.box.bodies('msg.user', now.session);
  expect(ends.flatMap(({ read }) => read).filter((id) => id === first?.id)).toHaveLength(1);
  expect(now.box.state(now.session)?.run).toBe('finished');
});

test.each<[number, When, string, string[], string]>([
  [1, 'before', 'the cut', carriedOn, 'finished'],
  [1, 'after', 'the cut', carriedOn, 'finished'],
  [2, 'after', 'it is told to carry on', ['cut', 'flux', 'cut', ...carriedOn.slice(1)], 'finished'],
  [3, 'before', 'the end of that', ['cut', 'flux', 'cut'], 'needs_you'],
])('killed once more at write %i, %s %s: no harm', async (write, when, _, rest, run) => {
  const folder = await tempFolder();
  await killed(folder, 3, 'after');
  await killed(folder, write, when);
  const now = await again(folder);
  expect(now.agent.read().filter((text) => text === 'hello')).toHaveLength(1);
  expect(chat(now)).toEqual(['operator', 'I begin.', ...rest]);
  expect(now.box.state(now.session)?.run).toBe(run);
});
