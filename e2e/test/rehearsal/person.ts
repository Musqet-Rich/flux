import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import type { Page } from '../page.ts';
import type { Program } from '../program.ts';
import type { Computer } from './computer.ts';
import type { World } from './releasing.ts';

// Somebody at that computer, with a browser beside it.
export interface Person {
  readonly t: TestContext;
  readonly world: World;
  readonly computer: Computer;
  readonly page: Page;
}

export const succeeds = async ({ computer, t }: Person, line: string): Promise<string> => {
  const { status, said } = await computer.type(line);
  assert.equal(status, 0, said);
  t.diagnostic(`${line}\n${said}`);
  return said;
};

export const isAt = async (person: Person, version: string): Promise<void> => {
  const said = await succeeds(person, 'fluxd --version');
  assert.ok(said.startsWith(`fluxd ${version}, commit `), said);
};

// As a person does, with Ctrl-C.
export const end = async (running: Program): Promise<void> => {
  running.child.stdin.write('\u0003');
  await running.ended;
};

// Holds that the agent whose turn was cut by an update was told so next, in the words of Flux. `messages`
// are those that agents have read, in turn.
export const mustTellOfCut = (messages: readonly string[]): void => {
  const isTold = messages.some(
    (message, at) =>
      message.includes('wait for me') &&
      /from Flux\b.*fluxd was updated during this turn/u.test(messages[at + 1] ?? ''),
  );
  assert.ok(isTold, 'the agent was told that its turn was cut');
};
