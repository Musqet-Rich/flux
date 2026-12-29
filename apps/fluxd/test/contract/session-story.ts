// A session from its first message to its last, with the log and the runner as they are and
// whatever program it is given, real or replayed.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { claudeAgent } from '../../src/agent/claude/claude-agent.ts';
import { signIns } from '../sign-ins.ts';
import { type RunningBox, startBox } from '../start-box.ts';
import type { Answer, Said } from './pretend-server.ts';
import { box as signsInOn, environment, type RunScenario } from './run-scenario.ts';
import { scenarioParts } from './scenario-parts.ts';
import { tellSession } from './tell-session.ts';
import type { Trial } from './try-with-claude.ts';

const answerTo = ({ marks, result, notice }: Said): Answer => {
  if (notice) return { say: 'It ended. Is that all?' };
  if (marks.includes('one') && !result) {
    return { tool: 'Write', input: { file_path: 'made.txt', content: 'made' } };
  }
  if (marks.includes('two') && !result) return scenarioParts.shell('sleep 1');
  if (marks.includes('four') && !result) {
    return scenarioParts.shell('sleep 1', { run_in_background: true });
  }
  return { say: `answer to ${marks.join(' ') || 'that'}` };
};

const signsInBy = 'ANTHROPIC_API_KEY';

// The same ids each time, as a replayed program knows its session by the recorded one.
const idsFrom = (start: number): (() => string) => {
  let last = start;
  return () => {
    last += 1;
    return `00000000-0000-4000-8000-${String(last).padStart(12, '0')}`;
  };
};

// Its first fluxd: four messages. One comes while a tool runs and is read in that turn, and the last
// leaves work behind that ends after its turn.
const begin = async (box: RunningBox, told: string[]): Promise<void> => {
  const { session } = box.open('MARK-one');
  await box.until(() => box.state(session)?.why === 'sign_in');
  told.push(
    `found: ${box
      .state(session)
      ?.foundSignIns?.map(({ name }) => name)
      .join(' ')}`,
  );
  signIns.answer(box, session, 'use');
  box.sessions.look();
  await box.running(session);
  box.send(session, 'MARK-two');
  await box.until(() =>
    box.live.some(({ topic, data }) => topic === 'tool' && 'name' in data && data.name === 'Bash'),
  );
  box.send(session, 'MARK-three', 'steer');
  await box.turns(session, 2);
  box.send(session, 'MARK-four');
  await box.until(() => (box.state(session)?.background ?? []).length > 0);
  told.push(
    `beside it: ${box
      .state(session)
      ?.background?.map(({ title }) => title)
      .join(' ')}`,
  );
  await box.turns(session, 4);
  await box.until(() => typeof box.state(session)?.context === 'number');
};

// Another fluxd and another process, which go on with the same history.
const goOn = async (box: RunningBox): Promise<void> => {
  const [{ session = '' } = {}] = box.store.values('session.created');
  box.send(session, 'MARK-five');
  await box.turns(session, 5);
};

const run = async (place: RunScenario): Promise<string[]> => {
  const { program, folder, server, env = {}, giveUp } = place;
  const [work, home] = [join(folder, 'work'), join(folder, 'home')];
  const [privateFolder, accountFolder] = [join(folder, 'private'), join(folder, 'account')];
  await Promise.all([work, home, privateFolder].map((one) => mkdir(one)));
  const told: string[] = [];
  const log = (text: string): void => {
    told.push(text);
  };
  const agent = claudeAgent({ program, box: signsInOn, privateFolder, log });
  const during = async (
    firstId: number,
    doing: (box: RunningBox, told: string[]) => Promise<void>,
  ): Promise<void> => {
    const box = startBox(agent, work, {
      agents: new Map([['claude', { agent, ownModel: 'sonnet' }]]),
      signIn: () => ({
        env: { ...environment(home, server, signsInBy), ...env },
        accountFolder,
      }),
      newId: idsFrom(firstId),
    });
    await Promise.race([doing(box, told), ...(giveUp ? [giveUp] : [])]);
    await box.sessions.close();
    told.push(...box.troubles.map(String));
    for (const { session = '' } of box.store.values('session.created')) {
      told.push(...tellSession(box, session));
    }
    box.store.close();
  };
  await during(0, begin);
  await during(100, goOn);
  return told;
};

const first = [
  'MARK-one: answer to that | finished, read 1, tools 1, files 1, sonnet 20+10',
  // One turn read both.
  'MARK-two MARK-three: answer to three | finished, read 2, tools 1, files 0, sonnet 20+10',
  'MARK-four: answer to that | finished, read 1, tools 1, files 0, sonnet 20+10',
  'by itself: It ended. Is that all? | finished, read 0, tools 0, files 0, sonnet 10+5',
];

export const sessionStory: Trial = {
  name: 'session',
  answerTo,
  run,
  expected: [
    `found: ANTHROPIC_BASE_URL ${signsInBy}`,
    'beside it: made up',
    ...first,
    'needs_you question none, context number',
    ...first,
    'MARK-five: answer to five | finished, read 1, tools 0, files 0, sonnet 10+5',
    'finished null none, context number',
  ],
};
