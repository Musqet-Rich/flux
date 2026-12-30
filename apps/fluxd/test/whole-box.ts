import { onTestFinished } from 'vitest';

import { openBox } from '../src/open-box.ts';
import type { BoxOptions, RunningBox } from '../src/start-box.ts';
import { startBox } from '../src/start-box.ts';
import type { Reached } from './app-line.ts';
import type { Person } from './people.ts';
import { person } from './people.ts';
import type { Caller, RealRelay } from './real-relay.ts';
import { callBox, realRelay } from './real-relay.ts';
import { tempFolder } from './temp-folder.ts';

export interface WholeBox {
  relay: RealRelay;
  home: string;
  // Its data folder.
  folder: string;
  box: Reached;
  // A member.
  app: Person;
  // All that fluxd said to the operator, and what went wrong with it.
  said: string[];
  // Starts fluxd and waits until its apps can reach it. It is closed after the test if the test does not do it.
  start: (options?: Partial<BoxOptions>) => Promise<RunningBox>;
}

// Until its box is in its room at the relay.
export const joined = async (caller: Caller): Promise<void> => {
  if ((await caller.texts.next()) !== 'host_joined') await joined(caller);
};

// All of fluxd in this process, with the real relay between it and its apps. Not started yet.
export const wholeBox = async (): Promise<WholeBox> => {
  const [relay, home, app] = [await realRelay(), await tempFolder(), await person()];
  const said: string[] = [];
  // It finds git, and no settings of whoever runs the tests.
  const env = {
    FLUXD_RELAY: relay.url.origin,
    PATH: process.env['PATH'],
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const start: WholeBox['start'] = async (options = {}) => {
    const box = await startBox({
      env,
      home,
      warn: (sentence) => {
        said.push(sentence);
      },
      fault: (error) => {
        said.push(String(error));
      },
      ...options,
    });
    onTestFinished(box.close);
    return box;
  };
  // Starts it, and waits until it is in its room at the relay.
  const reached = async (box: Reached, options?: Partial<BoxOptions>): Promise<RunningBox> => {
    const caller = await callBox(relay, app, box);
    const running = await start(options);
    await joined(caller);
    caller.close();
    return running;
  };
  // Makes the folder and the key.
  const { folder, close } = await start();
  await close();
  const box = await openBox(folder);
  await box.members.add({ key: app.key, type: 'app', name: undefined });
  box.close();
  return { relay, home, folder, box, app, said, start: (options) => reached(box, options) };
};
