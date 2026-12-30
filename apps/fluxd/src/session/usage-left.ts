import type { AgentSession, ModelUsage } from '../agent/agent.ts';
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

  startedFor(account: string | undefined): void {
    this.#account = account ?? null;
    this.#isKnown = false;
  }

  // As its turn is about to be cut. Never rejects.
  async readFrom(session: Pick<AgentSession, 'takeUsage'>): Promise<void> {
    this.#isKnown = await this.keep(session);
  }

  // For the next turn of who pays now. Gives back whether the agent said it. Never rejects.
  async keep(session: Pick<AgentSession, 'takeUsage'>): Promise<boolean> {
    const account = this.#account;
    const limit = timeLimit(patience);
    let usage: readonly ModelUsage[] | undefined;
    const read = async (): Promise<void> => {
      usage = await session.takeUsage();
    };
    try {
      await limit.holds(read());
    } catch {
      // As with one that is gone already, or cannot say it. Then nobody knows.
    } finally {
      limit.clear();
    }
    if (usage && usage.length > 0) this.#left = [...this.#left, { account, usage }];
    return usage !== undefined;
  }

  // For a turn that this account pays for. What another one paid for waits for a turn of that one.
  take(account: string | null): readonly ModelUsage[] {
    const taken = this.#left.filter((one) => one.account === account);
    this.#left = this.#left.filter((one) => one.account !== account);
    return taken.flatMap(({ usage }) => usage);
  }

  // The same for a turn that was cut. Nothing if its agent did not say what that turn used: a part of
  // it would look like all.
  takeCut(account: string | null): readonly ModelUsage[] | undefined {
    return this.#isKnown ? this.take(account) : undefined;
  }
}
