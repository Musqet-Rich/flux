import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';

import { type FileAgent, fileAgent } from './file-agent.ts';
import { runningBox } from './running-box.ts';
import type { RunningBox } from './start-box.ts';

const program = fileURLToPath(new URL('./session-until-killed.ts', import.meta.url));

export type When = 'before' | 'after';

// Runs a session until it is killed at this write.
const killed = async (
  folder: string,
  write: number,
  when: When,
  more: readonly string[] = [],
): Promise<void> => {
  const args = [program, folder, String(write), when, ...more];
  const child = spawn(process.execPath, args, { stdio: 'inherit' });
  await once(child, 'exit');
  expect(child.signalCode).toBe('SIGKILL');
};

export interface Again {
  readonly box: RunningBox;
  readonly agent: FileAgent;
  readonly session: string;
}

const isAtRest = (box: RunningBox, session: string): boolean =>
  box.state(session)?.doing === 'none' && box.queue(session).length === 0;

const atRest = (box: RunningBox, session: string): Promise<void> =>
  box.until(() => isAtRest(box, session));

// Starts it again on the same log, until nothing is left to do. `more`: the operator sends this once
// nothing goes on by itself, which lets go of what is held.
const again = async (folder: string, more?: string): Promise<Again> => {
  const agent = fileAgent(folder, () => [{ do: 'say', text: 'Again.' }]);
  const box = await runningBox(agent.agent, { in: folder });
  const { session = '' } = box.store.values('session.state')[0] ?? {};
  box.sessions.look();
  if (more !== undefined) {
    const waits = (): boolean => box.queue(session).some(({ status }) => status === 'waiting');
    await box.until(() => box.state(session)?.doing === 'none' && !waits());
    box.send(session, more);
  }
  await atRest(box, session);
  return { box, agent, session };
};

export const killedSession = { killed, again, atRest };
