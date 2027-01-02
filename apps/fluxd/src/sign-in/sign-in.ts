import type { Account } from '@flux/protocol';

import { AgentUnusableError } from '../agent/agent-unusable-error.ts';
import type { Agent, LogInCommand, SignInFound } from '../agent/agent.ts';
import { accountId } from '../session/account-id.ts';
import { LogInRun, type NoLogIn } from './log-in-run.ts';
import type { AccountFolder } from './new-account-folder.ts';
import type { SignInLimits } from './sign-in-limits.ts';

export interface SignInParts {
  readonly agent: Agent | undefined;
  readonly env: Readonly<Record<string, string>>;
  readonly newFolder: () => Promise<AccountFolder>;
  readonly limits: SignInLimits;
}

export type NoSignIn = NoLogIn | 'not_saved';
export type SignInEnd = { account: Account } | { why: NoSignIn };

type Place = Parameters<Agent['signIn']>[0];

// Who is signed in there now. Nothing if that cannot be told.
const whoIn = async (agent: Agent, place: Place): Promise<Account | undefined> => {
  const ask = (): Promise<SignInFound | null> => agent.signIn(place).catch(() => null);
  // Once more, as it may have been too slow.
  const account = ((await ask()) ?? (await ask()))?.account;
  const id = account && accountId(account);
  return account?.email === undefined || id === undefined
    ? undefined
    : { id, name: account.email, type: account.pays };
};

// One sign-in to a new account, from the start of the agent's command to who is signed in. It has a
// folder of its own, which is removed again if it comes to nothing and surely nobody is signed in
// there. What goes wrong in it is only ever told as one of `NoSignIn`, as an error could hold what the
// command was given.
export class SignIn {
  readonly #parts: SignInParts;
  // As soon as the command runs, or is not to.
  readonly #begun = Promise.withResolvers<LogInRun | null>();
  readonly #end: Promise<SignInEnd>;
  #command: LogInCommand | undefined;
  #run: LogInRun | undefined;
  #why: NoLogIn | undefined;
  #isLoggedIn = false;
  #isOver = false;

  constructor(parts: SignInParts) {
    this.#parts = parts;
    const clock = setTimeout(() => {
      this.end('timed_out');
    }, parts.limits.whole);
    this.#end = this.#live().finally(() => {
      clearTimeout(clock);
      this.#isOver = true;
    });
  }

  // It waits for nothing any more, though its process may still be ending.
  get isOver(): boolean {
    return this.#isOver || this.#why !== undefined;
  }

  // Once no process of it is left, and its folder is gone unless somebody is or may be signed in there.
  get gone(): Promise<unknown> {
    return this.#end;
  }

  async link(): Promise<{ link: string } | { why: NoSignIn }> {
    const found = await (await this.#begun.promise)?.link;
    if (found) return found;
    const end = await this.#end;
    return 'why' in end ? end : { why: 'failed' };
  }

  // `again`: that was not a whole code. After the end, and while one is looked at, it is how that came
  // out, whatever is given.
  async give(code: string): Promise<SignInEnd | 'again'> {
    const run = await this.#begun.promise;
    return (await run?.give(code)) === 'again' ? 'again' : this.#end;
  }

  // Too late once the command has signed somebody in.
  end(why: NoLogIn, atOnce = false): void {
    if (this.#isLoggedIn) return;
    this.#why ??= why;
    // One that was given a code may be saving the sign-in, and what it holds for that stays locked if it is
    // killed.
    this.#run?.end(why, atOnce && !this.#run.hasCode);
  }

  // As soon as it may. Resolves when no process is left.
  async close(): Promise<void> {
    this.end('cancelled', true);
    // Else the agent itself is being asked who it is, and that ends with the agent. Then the folder stays.
    if (this.#run && (await this.#run.over) !== 'done') await this.#end;
  }

  async #live(): Promise<SignInEnd> {
    const { agent, newFolder } = this.#parts;
    let folder: AccountFolder | undefined;
    let end: SignInEnd = { why: 'failed' };
    try {
      folder = agent?.logIn && (await newFolder());
      end = agent && folder ? await this.#logIn(agent, folder.path) : { why: 'no_agent' };
    } catch (error) {
      if (error instanceof AgentUnusableError) end = { why: 'no_agent' };
    }
    this.#begun.resolve(null);
    if ('why' in end) await this.#clear(folder).catch(() => {});
    return end;
  }

  // A command that was given a code may have signed somebody in, however it ended, and what it keeps
  // outside of the folder is found by nobody once that is gone. So it stays unless they are signed out. It
  // also stays if the command said that it went well and the agent then says that nobody is signed in: one
  // of the two is wrong.
  async #clear(folder: AccountFolder | undefined): Promise<void> {
    if (this.#isLoggedIn) return;
    const isOut =
      this.#run?.hasCode !== true || (await this.#command?.undo(this.#parts.limits.undo)) === true;
    if (isOut) await folder?.remove();
  }

  async #logIn(agent: Agent, folder: string): Promise<SignInEnd> {
    const { env, limits } = this.#parts;
    const place = { folder, accountFolder: folder, env };
    const command = await agent.logIn?.(place);
    if (command === undefined) return { why: 'no_agent' };
    this.#command = command;
    try {
      if (this.#why !== undefined) return { why: this.#why };
      const run = new LogInRun({ command, folder, limits });
      this.#run = run;
      this.#begun.resolve(run);
      await run.link;
      await command.started();
      const how = await run.over;
      await run.gone;
      if (how !== 'done') return { why: how };
      this.#isLoggedIn = true;
    } finally {
      await command.started();
    }
    const who = await whoIn(agent, place);
    return who === undefined ? { why: 'not_saved' } : { account: who };
  }
}
