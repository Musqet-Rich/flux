import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import { drafts } from '../../test/drafts.ts';
import { handApp } from '../../test/hand-app.ts';
import { noDetails } from '../../test/no-details.ts';
import type { AnsweredApps } from './answer-apps.ts';
import { answerApps } from './answer-apps.ts';

const answering = async (): Promise<{
  apps: AnsweredApps;
  world: Awaited<ReturnType<typeof answersWorld>>;
}> => {
  const world = await answersWorld();
  const { box, store, warnings } = world;
  const apps = answerApps({
    self: box.id,
    store,
    members: box.members,
    details: noDetails,
    attachments: world.attachments,
    now: () => 1000,
    version: '3.0.0',
    features: [],
    warn: (sentence) => {
      warnings.push(sentence);
    },
  });
  return { apps, world };
};

test('a finished piece comes after the last letters of it, though these are told later', async () => {
  const { apps, world } = await answering();
  const { session, append } = world;
  const app = handApp(apps.serve);
  app.hello();
  app.parts('session.page', { session, seen: {} });
  // As `runSessions` does it: what is shown is told a moment later, and what is written at once.
  queueMicrotask(() => {
    apps.live({ topic: 'stream', data: { session, turn: 't', at: 0, text: 'word' } });
  });
  append(drafts.say(session, 'word'));
  await Promise.resolve();
  const topics = app.frames.filter((one) => one.type === 'live').map(({ topic }) => topic);
  expect(topics).toEqual(['stream', 'entries', 'session']);
});
