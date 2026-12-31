import { join } from 'node:path';
import { onTestFinished } from 'vitest';

import { answerAndPush } from '../src/answer-and-push.ts';
import type { LogStore } from '../src/log/log-store.ts';
import { Patience } from '../src/team/patience.ts';
import type { AnswersWorld } from './answers-world.ts';
import { answersWorld } from './answers-world.ts';
import { bareBox } from './bare-box.ts';
import type { HandApp } from './hand-app.ts';
import { handApp } from './hand-app.ts';
import { person } from './people.ts';

export interface PushingWorld extends AnswersWorld {
  // A member of its own, that has said hello.
  phone: () => Promise<HandApp>;
}

// What answers the apps of a box, with their notifications.
export const worldThatPushes = async (
  around: (store: LogStore) => LogStore = (one) => one,
): Promise<PushingWorld> => {
  const at = await answersWorld();
  const { box, warnings } = at;
  const { serve, close } = answerAndPush({
    folder: join(at.file, '..'),
    self: box.id,
    store: around(at.store),
    members: box.members,
    ...bareBox,
    attachments: at.attachments,
    patience: new Patience(),
    now: () => 1_000_000,
    version: '3.0.0',
    features: [],
    warn: (sentence) => {
      warnings.push(sentence);
    },
    pairs: () => ({ methods: {}, gone: () => {} }),
  });
  onTestFinished(close);
  const phone = async (): Promise<HandApp> => {
    const { id, key } = await person();
    await box.members.add({ key, type: 'app', name: undefined });
    const app = handApp(serve, { id });
    app.hello();
    return app;
  };
  return { ...at, phone };
};
