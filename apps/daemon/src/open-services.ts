import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import type { HarnessConfigFiles } from './create-harness-config.ts';
import { createHarnessConfig } from './create-harness-config.ts';
import type { SkillsStore } from './create-skills-store.ts';
import { createSkillsStore } from './create-skills-store.ts';
import type { DaemonLock } from './acquire-daemon-lock.ts';
import { acquireDaemonLock } from './acquire-daemon-lock.ts';
import { openDatabase } from './open-database.ts';
import type { Stores } from './open-stores.ts';
import { openStores } from './open-stores.ts';
import { openProcessRegistry } from './processes/open-process-registry.ts';
import type { GitHubServices } from './pr-poller-daemon.ts';
import { prPollerDaemon } from './pr-poller-daemon.ts';
import type { Settled, SettleOrphansOptions } from './settle-orphans.ts';
import { settleOrphans } from './settle-orphans.ts';

// Everything under the data directory plus the process-local services, opened together: the
// one SQLite file (ADR 0006), the worktrees directory, the harness's config files, the ask
// registry and the git service. Owning the directory (`lock`) and settling what a dead daemon
// left in it (`settle`) are the daemon's to call on start, not `flux devices`', which opens
// the same directory beside a running daemon.

export interface Services extends Stores {
  worktreesDir: string;
  harnessConfig: HarnessConfigFiles;
  // Box-side skills under `<claudeDir>/skills` (protocol.md § 7 `skills.*`).
  skills: SkillsStore;
  git: GitHubServices['git'];
  // Watches the sessions' pull requests on GitHub (ADR 0045); started and stopped with the daemon.
  prPoller: GitHubServices['prPoller'];
  // What each session's agent started (ADR 0063 § 14); sampled from the start until the stop.
  processes: ReturnType<typeof openProcessRegistry>;
  // Refuses (`conflict`) while another daemon holds the directory (ADR 0017).
  lock: () => DaemonLock;
  // `push` sends the one `restarted` push a start makes (ADR 0042 §§ 12, 20).
  settle: (push?: Push) => Settled;
  close: () => void;
}

export interface ServicesOptions {
  dataDir: string;
  // The flux user's `~/.claude`, where CLAUDE.md and settings.json live.
  claudeDir: string;
  // The environment's repositories directory; the settings store overrides it once one is set.
  reposDir: string;
  // The shared folder's default (ADR 0063 § 9), `<home>/.flux/files`, until one is set.
  sharedFolder?: string;
  // The agents' close grace (close-child.ts), which a stopped process is given too.
  closeGraceMs?: number;
}

type Push = NonNullable<SettleOrphansOptions['heldWrites']>['push'];

// A start settles, in order (ADR 0017, ADR 0042 §§ 12, 20): what the last daemon left
// (settle-orphans.ts, which reads the self-update marker and drops or keeps held writes, a held
// `wake` dropped either way), then the routing work (delivery/settle-restart.ts). Settling's
// held-write push is kept back so the restart sends one push in all. The daemon resumes the
// sessions a self-update left holding writes (`resume`) only after both.
const settle = (stores: Stores, dataDir: string, push: Push): Settled => {
  const held: Parameters<Push>[0][] = [];
  const keep: Push = (message) => {
    held.push(message);
    return Promise.resolve();
  };
  const now = new Date();
  const heldWrites = { ...stores, dataDir, push: keep, now, routed: stores.delivery.live() };
  const settled = settleOrphans({ ...stores, heldWrites });
  const interrupted = settled.interrupted ?? [];
  const facts = { selfUpdate: settled.selfUpdate === true, now, interrupted, held };
  const restarted = stores.restart(facts, push);
  return { ...settled, restarted };
};

export const openServices = (options: ServicesOptions): Services => {
  const worktreesDir = join(options.dataDir, 'worktrees');
  mkdirSync(worktreesDir, { recursive: true });
  const db = openDatabase(join(options.dataDir, 'flux.sqlite'));
  const attachmentsDir = join(options.dataDir, 'attachments');
  const stores = openStores(db, options.reposDir, attachmentsDir, options.sharedFolder);
  const { git, prPoller } = prPollerDaemon({ ...stores, db });
  return {
    ...stores,
    worktreesDir,
    harnessConfig: createHarnessConfig(options.claudeDir),
    skills: createSkillsStore(join(options.claudeDir, 'skills')),
    git,
    prPoller,
    processes: openProcessRegistry(stores.sessions, options.closeGraceMs),
    lock: () => acquireDaemonLock(options.dataDir),
    settle: (push) =>
      push === undefined ? settleOrphans(stores) : settle(stores, options.dataDir, push),
    close: () => {
      prPoller.stop();
      db.close();
    },
  };
};
