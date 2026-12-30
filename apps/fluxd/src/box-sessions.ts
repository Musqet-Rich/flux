import { ids } from '@flux/protocol';
import { randomUUID } from 'node:crypto';

import { accountsAtStart } from './accounts-at-start.ts';
import { checkAgents } from './check-agents.ts';
import type { CommandParts } from './commands/may-do.ts';
import { runSessions } from './commands/run-sessions.ts';
import { DiskFullError } from './log/disk-full-error.ts';
import type { LogStore } from './log/log-store.ts';
import type { Members } from './members/members.ts';
import type { Repos } from './repos/open-repos.ts';

export interface BoxSessionsOptions extends Pick<
  CommandParts,
  | 'agents'
  | 'signIn'
  | 'endLeftovers'
  | 'reposFolder'
  | 'features'
  | 'live'
  | 'details'
  | 'attachments'
  | 'hasCommand'
  | 'now'
> {
  // This box.
  self: string;
  store: LogStore;
  repos: CommandParts['repos'] & Pick<Repos, 'close'>;
  members: Members;
  // Says a sentence to the operator.
  warn: (sentence: string) => void;
}

const app = 'app:';
// Some sessions wait only for a time, such as a reset. After a sleep this comes soon as well.
const minute = 60_000;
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

// Never what an error says, as that can have in it what is in the log.
const full = 'the disk is full. What the sessions of this box do next waits until there is room.';
const sentenceOf = (error: unknown): string =>
  error instanceof DiskFullError
    ? full
    : 'a step of a session went wrong and was not done. It is tried again within a minute.';

interface Troubles {
  say: (error: unknown) => void;
  // The same log, which notices that something was written.
  log: LogStore;
  // Does a step. What was said can be said again once one has written something without trouble.
  during: (step: () => void) => void;
}

// Every new entry has the sessions look again, so each trouble is said once until a step has gone
// well.
const troublesOf = (store: LogStore, warn: (sentence: string) => void): Troubles => {
  const said = new Set<string>();
  let isWell = false;
  let hasTrouble = false;
  const say = (error: unknown): void => {
    hasTrouble = true;
    isWell = false;
    const sentence = sentenceOf(error);
    if (!said.has(sentence)) warn(sentence);
    said.add(sentence);
  };
  return {
    say,
    log: {
      ...store,
      append: (drafts) => {
        const written = store.append(drafts);
        isWell = true;
        return written;
      },
    },
    during: (step) => {
      hasTrouble = false;
      try {
        step();
      } catch (error) {
        say(error);
      }
      if (isWell && !hasTrouble) said.clear();
    },
  };
};

// The one place where the sessions of this box are started and ended. Gives what ends them, and
// resolves when their agents are gone.
export const boxSessions = (options: BoxSessionsOptions): (() => Promise<void>) => {
  const { self, store, members, warn, ...parts } = options;
  const troubles = troublesOf(store, warn);
  const running = runSessions({
    ...parts,
    box: self,
    log: troubles.log,
    isFromMember: fromMember(self, members),
    trouble: troubles.say,
    newId: randomUUID,
  });
  let isDue = false;
  // Later, as whoever wrote is in the middle of a step, and once for all that is written in it.
  const look = (): void => {
    if (isDue) return;
    isDue = true;
    queueMicrotask(() => {
      isDue = false;
      troubles.during(running.look);
    });
  };
  const unwatch = store.watch(look);
  // A message may have waited for that file.
  const unwatchFiles = parts.attachments.watch(look);
  // Somebody who was in doubt may be believed now.
  members.watch(look);
  look();
  // Never rejects.
  const renew = (): void => void running.renewHistories();
  renew();
  const endChecks = checkAgents({ agents: parts.agents, env: parts.signIn().env, warn });
  // After the check has begun, as it waits for that.
  const endLooks = accountsAtStart({ ...parts, box: self, log: store, trouble: troubles.say });
  const clocks = [setInterval(look, minute), setInterval(renew, betweenRenewals)];
  return async () => {
    unwatch();
    unwatchFiles();
    for (const clock of clocks) clearInterval(clock);
    // Or one that hangs would be waited for, and whoever ends fluxd may not wait that long.
    for (const here of parts.agents.values()) here?.agent.close();
    const looked = endLooks();
    // In the same go as the sessions, or what this ends would count as failed.
    parts.repos.close();
    // The sessions first, so that none goes on while a check is waited for.
    await running.close();
    await Promise.all([endChecks(), looked]);
  };
};
