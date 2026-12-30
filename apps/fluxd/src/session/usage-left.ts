import type { AgentSession, ModelUsage } from '../agent/agent.ts';
import { EntryRefusedError } from '../log/entry-refused-error.ts';
import { timeLimit } from './time-limit.ts';

// An agent that does not say it in this time is ended all the same.
const patience = 2000;

interface Left {
  readonly account: string | null;
  readonly usage: readonly ModelUsage[];
}

// What the agents of a session have used that is in no turn yet. Each is asked for it before fluxd ends
// it, as the next one begins to count anew (5-accounts, 3.5).
export class UsageLeft {
  // Who pays for the one that runs. That holds until it ends.
  #account: string | null = null;
  #left: readonly Left[] = [];
  #isKnown = false;
  // The log refused some of it, so what is left is not all.
  #isRefused = false;

  startedFor(account: string | undefined): void {
    this.#account = account ?? null;
    this.#isKnown = false;
  }

  // As its turn is about to be cut. Never rejects.
  async readFrom(session: Pick<AgentSession, 'takeUsage'>): Promise<void> {
    this.#isKnown = await this.keep(session);
  }

  // For the next turn of who pays now. Gives back whether the agent said it in time. If it says it
  // later that counts as well, as the agent does not say it twice. Never rejects.
  async keep(session: Pick<AgentSession, 'takeUsage'>): Promise<boolean> {
    const account = this.#account;
    const limit = timeLimit(patience);
    const read = async (): Promise<void> => {
      this.add(account, await session.takeUsage());
    };
    try {
      return await limit.holds(read());
    } catch {
      // As with one that is gone already, or cannot say it. Then nobody knows.
      return false;
    } finally {
      limit.clear();
    }
  }

  add(account: string | null, usage: readonly ModelUsage[]): void {
    if (usage.length > 0) this.#left = [...this.#left, { account, usage }];
  }

  // For a turn that this account pays for. What another one paid for waits for a turn of that one. It
  // stays here if `write` throws, as then it is in no turn yet. But not if the log refuses it: no later
  // try can mend that, and the turn could never be closed.
  take(account: string | null, write: (usage: readonly ModelUsage[]) => void): void {
    const isIts = (one: Left): boolean => one.account === account;
    const usage = this.#left.filter((one) => isIts(one)).flatMap((one) => one.usage);
    const drop = (): void => {
      this.#left = this.#left.filter((one) => !isIts(one));
    };
    try {
      write(usage);
    } catch (error) {
      if (error instanceof EntryRefusedError) {
        this.#isRefused ||= usage.length > 0;
        drop();
      }
      throw error;
    }
    drop();
  }

  // The same for a turn that was cut. Nothing if its agent did not say what that turn used: a part of
  // it would look like all.
  takeCut(account: string | null, write: (usage?: readonly ModelUsage[]) => void): void {
    if (this.#isKnown && !this.#isRefused) this.take(account, write);
    else write();
    this.#isRefused = false;
  }
}
