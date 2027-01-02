import { onTestFinished } from 'vitest';

import { CheckApp } from '../../../packages/pretend-fluxd/src/checks/check-app.ts';
import { appLine } from './app-line.ts';
import type { WholeBox } from './whole-box.ts';

export interface CheckAppOptions extends Pick<WholeBox, 'relay' | 'app' | 'box'> {
  // What it says that it can, as another box does.
  features?: string[];
}

// An app that has said hello to a whole box, as the shared checks use it.
export const checkApp = async ({
  relay,
  app,
  box,
  features = [],
}: CheckAppOptions): Promise<CheckApp> => {
  const open = appLine(relay, app, box);
  const bench = { open, box: box.id, agent: 'claude', long: '', give: '' };
  const one = new CheckApp({ ...bench, patience: 60_000 });
  onTestFinished(() => {
    one.close();
  });
  await one.greet({ features });
  await one.rows();
  return one;
};
