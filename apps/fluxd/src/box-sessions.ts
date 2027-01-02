import { ids } from '@flux/protocol';

import { AccountLooks, type AccountLooksOptions } from './account-looks.ts';
import type { AwakeClock } from './away/awake-clock.ts';
import { checkAgents } from './check-agents.ts';
import type { CommandParts } from './commands/may-do.ts';
import { type RunningSessions, runSessions } from './commands/run-sessions.ts';
import type { LogStore } from './log/log-store.ts';
import type { Members } from './members/members.ts';
import type { Repos } from './repos/open-repos.ts';
import { type SessionTroubles, sessionTroubles } from './session-troubles.ts';

export interface BoxSessionsOptions extends Pick<
  CommandParts,
  | 'agents'
  | 'signIn'
  | 'endLeftovers'
  | 'eraseHistory'
  | 'forget'
  | 'reposFolder'
  | 'features'
  | 'live'
  | 'details'
  | 'attachments'
  | 'notes'
  | 'hasCommand'
  | 'pullRequests'
  | 'github'
  | 'patience'
  | 'updates'
  | 'isPaused'
  | 'cutsAt'
  | 'now'
> {
  // This box.
  self: string;
  store: LogStore;
  repos: CommandParts['repos'] & Pick<Repos, 'close'>;
  members: Members;
  // How long this box was away.
  awake: AwakeClock;
  // See `AccountLooks`.
  hasApp: AccountLooksOptions['hasApp'];
  accountWishes: AccountLooksOptions['accountWishes'];
  // Says a sentence to the operator.
  warn: (sentence: string) => void;
}

export interface BoxSessions {
  // Something new waits for this session.
  readonly poke: (session: string) => void;
  // Resolves when their agents are gone.
  readonly end: () => Promise<void>;
}

const app = 'app:';
// Some sessions wait only for a time, such as a reset. After a sleep this comes soon as well.
const minute = 60_000;
// As `AwakeClock` expects it.
const betweenBeats = 5000;
// Claude cleans up histories that nobody used for some weeks.
const betweenRenewals = 6 * 60 * minute;

// 2-messages-versions, 3.2 step 4. An app that nobody here knows may have been let in at the box
// that took the command, and its record is on the way.
const fromMember =
  (self: string, members: Members): CommandParts['isFromMember'] =>
  ({ log, body: { by } }) => {
    const box = ids.boxOf(log);
    // A limited one writes no commands that count.
    if (box !== self && members.standing(box) !== 'served') return false;
    return (
      !by.startsWith(app) || ['served', 'stranger'].includes(members.standing(by.slice(app.length)))
    );
  };

// `look`: something may be due. `beat`: to be called all the time, as only that tells of a sleep.
// `waking`: as `SessionParts` has it, for what was under way when the computer went to sleep.
const looking = (
  awake: AwakeClock,
  running: Pick<RunningSessions, 'look' | 'retry' | 'woke' | 'isWaking' | 'isTakenUp'>,
  { during }: Pick<SessionTroubles, 'during'>,
  // Somebody may have signed in or out during the sleep.
  lookAtAccounts: AccountLooks['ask'],
): { look: () => void; beat: () => void; waking: CommandParts['waking'] } => {
  const woke = (): void => {
    running.woke();
    void lookAtAccounts();
  };
  // At once, or a box that is new and soon started again would count as one that was long away.
  if (running.isTakenUp()) awake.up();
  let isDue = false;
  // Later, as whoever wrote is in the middle of a step, and once for all that is written in it.
  const look = (): void => {
    if (isDue) return;
    isDue = true;
    queueMicrotask(() => {
      isDue = false;
      // Whatever called for it may be the first to run after a sleep.
      if (awake.beat()) woke();
      during(running.look);
    });
  };
  return {
    look,
    waking: (): Promise<void> | undefined => {
      if (awake.beat()) woke();
      if (!running.isWaking()) return undefined;
      look();
      // That look is in the line already, so it comes before whoever waits for this.
      return Promise.resolve();
    },
    beat: () => {
      if (awake.beat()) {
        woke();
        look();
      } else if (running.isTakenUp()) {
        awake.up();
        during(running.retry);
      }
    },
  };
};

// Calls each of these again and again, so many milliseconds apart. Gives what ends that.
const clocks = (all: readonly (readonly [() => void, number])[]): (() => void) => {
  const running = all.map(([act, apart]) => setInterval(act, apart));
  return () => {
    for (const clock of running) clearInterval(clock);
  };
};

const poking =
  (running: Pick<RunningSessions, 'poke'>, { during }: Pick<SessionTroubles, 'during'>) =>
  (session: string): void => {
    during(() => {
      running.poke(session);
    });
  };

// Looks after all that could let something go on. Gives what ends that.
const watching = (
  { store, attachments, members }: BoxSessionsOptions,
  look: () => void,
): (() => void) => {
  // A message may have waited for that file.
  const all = [store.watch(look), attachments.watch(look)];
  // Somebody who was in doubt may be believed now.
  members.watch(look);
  return () => {
    for (const stop of all) stop();
  };
};

// The one place where the sessions of this box are started and ended.
export const boxSessions = (options: BoxSessionsOptions): BoxSessions => {
  const { self, store, members, warn, awake, ...parts } = options;
  const troubles = sessionTroubles(store, warn);
  // It runs already at its start, when no sleep can have been.
  const wakes: { waking?: CommandParts['waking'] } = {};
  const running = runSessions(
    {
      ...parts,
      box: self,
      log: troubles.log,
      isFromMember: fromMember(self, members),
      trouble: troubles.say,
      waking: () => wakes.waking?.(),
      isUpdated: awake.isUpdated,
      newId: () => crypto.randomUUID(),
    },
    awake,
  );
  const accounts = new AccountLooks({ ...options, box: self, log: store, trouble: troubles.say });
  const { look, beat, waking } = looking(awake, running, troubles, accounts.ask);
  wakes.waking = waking;
  const unwatch = watching(options, look);
  look();
  // Never rejects.
  const renew = (): void => void running.renewHistories();
  renew();
  const endChecks = checkAgents({ agents: parts.agents, env: parts.signIn().env, warn });
  // After the check has begun, as it waits for that.
  accounts.tick();
  const stopClocks = clocks([
    [beat, betweenBeats],
    [accounts.tick, betweenBeats],
    [look, minute],
    [renew, betweenRenewals],
  ]);
  const end = async (): Promise<void> => {
    unwatch();
    stopClocks();
    // Or one that hangs would be waited for, and whoever ends fluxd may not wait that long.
    for (const here of parts.agents.values()) here?.agent.close();
    const looked = accounts.close();
    // In the same go as the sessions, or what this ends would count as failed.
    parts.repos.close();
    // The sessions first, so that none goes on while a check is waited for.
    await running.close();
    await Promise.all([endChecks(), looked]);
  };
  return { end, poke: poking(running, troubles) };
};
