import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { onTestFinished } from 'vitest';

import { callBox } from '../real-relay.ts';
import { joined, type WholeBox } from '../whole-box.ts';
import type { HowItIs } from './box-program.ts';

export interface MeasuredBox {
  // What it did since it was asked the last time, and how it is now.
  readonly how: () => Promise<HowItIs>;
  // From now on also where its time goes.
  readonly watch: () => Promise<void>;
  // The programs that it has started and that still run.
  readonly children: () => number;
  readonly close: () => Promise<void>;
}

// Starts it on this folder, and waits until its apps can reach it. Killed after the test.
export const measuredBox = async ({
  relay,
  app,
  box,
  home,
  folder,
}: WholeBox): Promise<MeasuredBox> => {
  const caller = await callBox(relay, app, box);
  const program = fileURLToPath(new URL('box-program.ts', import.meta.url));
  const child = spawn(process.execPath, ['--expose-gc', program], {
    // It finds git, and neither an agent nor `gh`.
    env: { PATH: '/usr/bin:/bin', HOME: home, FLUXD_DATA: folder, FLUXD_RELAY: relay.url.origin },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  await Promise.all([joined(caller), once(child, 'message')]);
  caller.close();
  const ask = async (question: string): Promise<unknown> => {
    const answer = once(child, 'message');
    child.send(question);
    const [said] = await answer;
    return said;
  };
  return {
    how: async () => (await ask('how')) as HowItIs,
    watch: async () => {
      await ask('watch');
    },
    children: () =>
      execFileSync('/bin/ps', ['-axo', 'ppid='], { encoding: 'utf8' })
        .split('\n')
        .filter((one) => Number(one) === child.pid).length,
    close: async () => {
      const gone = once(child, 'exit');
      child.send('close');
      await gone;
    },
  };
};
