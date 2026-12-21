import type { AgentSpec, FluxSettings } from '@flux/protocol';
import { settings } from '@flux/protocol';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { DatabaseSync, StatementSync } from 'node:sqlite';

import { denyDefault } from './compaction-guard/deny-default.ts';
import { contextLevel } from './context-level.ts';
import { DaemonError } from './daemon-error.ts';
import { helpAgentSpec } from './help-agent-spec.ts';

// The box's runtime settings (protocol.md § 7, `settings.get`/`settings.set`), one JSON row in
// the `settings` table, with the context thresholds (ADR 0042 § 20) in a row of their own. Anything
// not stored falls back to the defaults below, so a fresh box behaves exactly as before the
// operator touched anything.

export interface SettingsStore {
  get: () => FluxSettings;
  // Throws bad_params for a patch `set` would refuse.
  check: (patch: Partial<FluxSettings>) => void;
  set: (patch: Partial<FluxSettings>) => FluxSettings;
  // Saved Agents (ADR 0023 § 2), stored as their own JSON row; `setAgents` replaces the whole
  // list. A malformed or foreign-build row reads as no Agents rather than throwing.
  getAgents: () => AgentSpec[];
  setAgents: (agents: AgentSpec[]) => AgentSpec[];
  // The `chain` Agents by name (ADR 0042 § 1), their own row; a malformed row reads as none.
  getChainAgents: () => string[];
  setChainAgents: (names: string[]) => void;
  // The routing kill switch (ADR 0042 § 15), its own row; on unless stored off.
  getRouting: () => boolean;
  setRouting: (on: boolean) => void;
  // First-run seeding of the default Agents (the "Help" Agent). Runs once ever, guarded by a
  // marker row: it adds "Help" only when no Agent of that name exists, and never re-adds it after
  // the operator deletes it — so it neither clobbers an operator's edits nor resurrects a deletion.
  seedDefaults: () => void;
}

export interface SettingsStoreOptions {
  db: DatabaseSync;
  // The environment's repositories directory, the default until one is stored.
  reposDir: string;
  // The shared folder's default (ADR 0063 § 9) until one is stored; `~/.flux/files` if omitted.
  sharedFolder?: string;
}

// The seeded Help Agent's deny list before ADR 0042 § 20 added MultiEdit and NotebookEdit. A
// saved Help Agent still holding exactly it is upgraded at start; one the operator edited is left
// as it stands, and judged as it is.
const oldHelpDeny = ['Bash', 'Edit', 'Write'];

// The seeded role before ADR 0063 § 10 removed flux_help, so a saved Help Agent still holding it
// word for word is upgraded at start; one the operator edited is kept.
const oldHelpRole =
  "You are the flux help agent. Answer the operator's natural-language questions about flux " +
  'plainly and briefly. Use the flux_help tool to look things up in the manual rather than ' +
  "guessing. If the flux_help tool doesn't cover the question, consult the project's public " +
  'repository at https://github.com/Musqet-Rich/flux — use WebFetch to read a specific file or ' +
  'page there, and WebSearch only to find where something lives — then answer plainly. You ' +
  'cannot change their machine.';

// Likewise its role from before flux_help was removed (ADR 0063 § 10): upgraded only while it is
// still the seeded text word for word.
const upgradeHelpAgent = (agent: AgentSpec): AgentSpec => {
  if (agent.name !== helpAgentSpec.name) return agent;
  const list = agent.tools?.mode === 'deny' ? (agent.tools.list ?? []) : [];
  const old = list.length === oldHelpDeny.length && oldHelpDeny.every((t) => list.includes(t));
  const staleRole = agent.role === oldHelpRole;
  if (!old && !staleRole) return agent;
  return {
    ...agent,
    ...(old ? { tools: helpAgentSpec.tools } : {}),
    ...(staleRole ? { role: helpAgentSpec.role } : {}),
  };
};

const key = 'flux';
// The thresholds stay out of the `flux` row: a daemon from before them rejects a row with keys it
// does not know and falls back to the defaults for every setting, so a rollback would lose them.
const thresholdsKey = 'context_thresholds';
const agentsKey = 'agents';
const seededKey = 'defaults_seeded';
const chainAgentsKey = 'chain_agents';
const routingKey = 'routing';
// The shared folder (ADR 0063 § 9), its own row like the thresholds, so a rolled-back daemon
// never meets the key in the `flux` row.
const sharedKey = 'shared_folder';
// The compaction guard's deny mark (ADR 0063 § 6.5), its own row: a rolled-back daemon would
// refuse the whole thresholds row for a key it does not know, and lose high and red with it.
const denyKey = 'compaction_deny';
// The quiet-push settings (ADR 0060 § 3), their own row for the same reason as the thresholds.
const quietKey = 'quiet_pushes';
const quietDefaults = {
  quietHours: null,
  mutedUntil: null,
  activeWindowMinutes: 10,
  pushDelayMinutes: 15,
} satisfies Partial<FluxSettings>;

const defaultShared = (): string => join(homedir(), '.flux', 'files');

const defaults = (reposDir: string, sharedFolder: string): FluxSettings => ({
  reposDir,
  sharedFolder,
  defaultHarness: 'claude',
  notifyOnAsk: true,
  // Progress is not pushed unless the operator asks for it (ADR 0060 § 3.4).
  notifyOnIdle: false,
  notifyOnDone: false,
  contextHighTokens: contextLevel.defaults.high,
  contextRedTokens: contextLevel.defaults.red,
  ...quietDefaults,
});

const parse = (value: unknown): Partial<FluxSettings> => {
  if (typeof value !== 'string') return {};
  try {
    const wrapped: { flux: unknown } = { flux: JSON.parse(value) };
    return settings.isPatch(wrapped) ? (wrapped.flux ?? {}) : {};
  } catch {
    return {};
  }
};

const parseThresholds = (value: unknown): Partial<FluxSettings> => {
  const stored = parse(value);
  return {
    ...(stored.contextHighTokens === undefined
      ? {}
      : { contextHighTokens: stored.contextHighTokens }),
    ...(stored.contextRedTokens === undefined ? {} : { contextRedTokens: stored.contextRedTokens }),
  };
};

const parseQuiet = (value: unknown): Partial<FluxSettings> => {
  const { quietHours, mutedUntil, activeWindowMinutes, pushDelayMinutes } = parse(value);
  return {
    ...(quietHours === undefined ? {} : { quietHours }),
    ...(mutedUntil === undefined ? {} : { mutedUntil }),
    ...(activeWindowMinutes === undefined ? {} : { activeWindowMinutes }),
    ...(pushDelayMinutes === undefined ? {} : { pushDelayMinutes }),
  };
};

// The `flux` row in exactly the shape every daemon reads; the thresholds, the deny mark, the
// quiet-push settings and the shared folder go in rows of their own.
const split = (
  next: FluxSettings,
): { flux: string; thresholds: string; quiet: string; shared: string; deny: string } => {
  const { contextHighTokens, contextRedTokens, contextDenyTokens, sharedFolder, ...rest } = next;
  const { quietHours, mutedUntil, activeWindowMinutes, pushDelayMinutes, ...flux } = rest;
  return {
    flux: JSON.stringify(flux),
    thresholds: JSON.stringify({ contextHighTokens, contextRedTokens }),
    quiet: JSON.stringify({ quietHours, mutedUntil, activeWindowMinutes, pushDelayMinutes }),
    shared: JSON.stringify({ sharedFolder }),
    deny: JSON.stringify({ contextDenyTokens }),
  };
};

const parseDeny = (value: unknown): Partial<FluxSettings> => {
  const { contextDenyTokens } = parse(value);
  return contextDenyTokens === undefined ? {} : { contextDenyTokens };
};

const parseShared = (value: unknown): Partial<FluxSettings> => {
  const { sharedFolder } = parse(value);
  return sharedFolder === undefined ? {} : { sharedFolder };
};

// The saved-Agents row, validated whole through the protocol guard; an unknown key or a bad
// element reads as no Agents rather than corrupting the list.
const parseAgents = (value: unknown): AgentSpec[] => {
  if (typeof value !== 'string') return [];
  try {
    const wrapped: { agents: unknown } = { agents: JSON.parse(value) };
    return settings.isPatch(wrapped) ? (wrapped.agents ?? []) : [];
  } catch {
    return [];
  }
};

const parseChainAgents = (value: unknown): string[] => {
  if (typeof value !== 'string') return [];
  try {
    const wrapped: { chainAgents: unknown } = { chainAgents: JSON.parse(value) };
    return settings.isPatch(wrapped) ? (wrapped.chainAgents ?? []) : [];
  } catch {
    return [];
  }
};

// Field by field, so a stored row from another build carries nothing unknown into the result.
const fields = (base: FluxSettings, patch: Partial<FluxSettings>): FluxSettings => ({
  reposDir: patch.reposDir ?? base.reposDir,
  defaultHarness: patch.defaultHarness ?? base.defaultHarness,
  notifyOnAsk: patch.notifyOnAsk ?? base.notifyOnAsk,
  notifyOnIdle: patch.notifyOnIdle ?? base.notifyOnIdle,
  notifyOnDone: patch.notifyOnDone ?? base.notifyOnDone,
  contextHighTokens:
    patch.contextHighTokens ?? base.contextHighTokens ?? contextLevel.defaults.high,
  contextRedTokens: patch.contextRedTokens ?? base.contextRedTokens ?? contextLevel.defaults.red,
  // null is a value here (no quiet hours, not muted), so only an absent key keeps the base.
  quietHours: patch.quietHours === undefined ? (base.quietHours ?? null) : patch.quietHours,
  mutedUntil: patch.mutedUntil === undefined ? (base.mutedUntil ?? null) : patch.mutedUntil,
  activeWindowMinutes:
    patch.activeWindowMinutes ?? base.activeWindowMinutes ?? quietDefaults.activeWindowMinutes,
  pushDelayMinutes:
    patch.pushDelayMinutes ?? base.pushDelayMinutes ?? quietDefaults.pushDelayMinutes,
  ...((patch.sharedFolder ?? base.sharedFolder) === undefined
    ? {}
    : { sharedFolder: patch.sharedFolder ?? base.sharedFolder }),
});

// The deny mark left unset follows amber and red (deny-default.ts), so it is never stored by
// a save that did not set it.
const merge = (base: FluxSettings, patch: Partial<FluxSettings>): FluxSettings => {
  const high = patch.contextHighTokens ?? base.contextHighTokens ?? contextLevel.defaults.high;
  const red = patch.contextRedTokens ?? base.contextRedTokens ?? contextLevel.defaults.red;
  return {
    ...fields(base, patch),
    contextDenyTokens: patch.contextDenyTokens ?? base.contextDenyTokens ?? denyDefault(high, red),
  };
};

// The floors keep both levels meaningful: high at least 50k, red above high and at least 120k
// (so a manager's later compaction trigger, red less 20k, never falls below 100k). A patch that
// sets one is judged against the stored value of the other (ADR 0042 § 20). The guard's deny
// mark need only be above high (ADR 0063 § 6.5); it is not tied to red.
const minHigh = 50_000;
const minRed = 120_000;

const checkThresholds = (stored: FluxSettings, patch: Partial<FluxSettings>): void => {
  const high = patch.contextHighTokens ?? stored.contextHighTokens ?? contextLevel.defaults.high;
  const red = patch.contextRedTokens ?? stored.contextRedTokens ?? contextLevel.defaults.red;
  const deny = patch.contextDenyTokens ?? stored.contextDenyTokens ?? denyDefault(high, red);
  if (high < minHigh)
    throw new DaemonError('bad_params', 'contextHighTokens must be at least 50000');
  if (red < minRed) throw new DaemonError('bad_params', 'contextRedTokens must be at least 120000');
  if (red <= high) {
    throw new DaemonError('bad_params', 'contextRedTokens must be above contextHighTokens');
  }
  if (deny <= high) {
    throw new DaemonError('bad_params', 'contextDenyTokens must be above contextHighTokens');
  }
};

// A deny mark equal to the one amber and red give (an unchanged form sending it back) stays
// unstored, so it keeps following them.
const followsLevels = (next: FluxSettings): boolean =>
  next.contextDenyTokens ===
  denyDefault(
    next.contextHighTokens ?? contextLevel.defaults.high,
    next.contextRedTokens ?? contextLevel.defaults.red,
  );

const isDirectory = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

// An absolute, normalised path (no trailing slash, no `..`) to an existing directory; anything
// else would break every `sessions.create` until it was changed back.
const cleanReposDir = (patch: Partial<FluxSettings>): Partial<FluxSettings> => {
  if (patch.reposDir === undefined) return patch;
  if (!patch.reposDir.startsWith('/')) {
    throw new DaemonError('bad_params', 'reposDir must be an absolute path');
  }
  const reposDir = resolve(patch.reposDir);
  if (!isDirectory(reposDir)) {
    throw new DaemonError('bad_params', `reposDir ${reposDir} is not a directory`);
  }
  return { ...patch, reposDir };
};

const exists = (path: string): boolean => {
  try {
    statSync(path);
    return true;
  } catch {
    return false;
  }
};

// Absolute and normalised like `reposDir`, but it need not exist yet: the daemon makes it on first
// use. Something there that is not a directory is refused, since it could never be served.
const cleanShared = (patch: Partial<FluxSettings>): Partial<FluxSettings> => {
  if (patch.sharedFolder === undefined) return patch;
  if (!patch.sharedFolder.startsWith('/')) {
    throw new DaemonError('bad_params', 'sharedFolder must be an absolute path');
  }
  const sharedFolder = resolve(patch.sharedFolder);
  if (exists(sharedFolder) && !isDirectory(sharedFolder)) {
    throw new DaemonError('bad_params', `sharedFolder ${sharedFolder} is not a directory`);
  }
  return { ...patch, sharedFolder };
};

const clean = (patch: Partial<FluxSettings>): Partial<FluxSettings> =>
  cleanShared(cleanReposDir(patch));

const routingRow = (
  value: (row: string) => unknown,
  upsert: StatementSync,
): Pick<SettingsStore, 'getRouting' | 'setRouting'> => ({
  getRouting: () => value(routingKey) !== 'off',
  setRouting: (on) => {
    upsert.run(routingKey, on ? 'on' : 'off');
  },
});

// A `flux` row holding thresholds (an unreleased build of that change) still reads; the
// thresholds row wins over it.
const read = (base: FluxSettings, value: (row: string) => unknown): FluxSettings =>
  merge(base, {
    ...parse(value(key)),
    ...parseThresholds(value(thresholdsKey)),
    ...parseQuiet(value(quietKey)),
    ...parseShared(value(sharedKey)),
    ...parseDeny(value(denyKey)),
  });

// The stored settings with the deny mark only when one was saved, so a save that moves amber or
// red moves an unset mark with them.
const fluxRows = (
  base: FluxSettings,
  value: (row: string) => unknown,
  upsert: StatementSync,
): Pick<SettingsStore, 'get' | 'check' | 'set'> => {
  const get = (): FluxSettings => read(base, value);
  const stored = (): FluxSettings => {
    const { contextDenyTokens: _derived, ...rest } = get();
    const deny = parseDeny(value(denyKey)).contextDenyTokens;
    return deny === undefined ? rest : { ...rest, contextDenyTokens: deny };
  };
  return {
    get,
    check: (patch) => {
      clean(patch);
      checkThresholds(stored(), patch);
    },
    set: (patch) => {
      const now = stored();
      checkThresholds(now, patch);
      const next = merge(now, clean(patch));
      const rows = split(next);
      upsert.run(key, rows.flux);
      upsert.run(thresholdsKey, rows.thresholds);
      upsert.run(quietKey, rows.quiet);
      upsert.run(sharedKey, rows.shared);
      if (now.contextDenyTokens !== undefined || !followsLevels(next))
        upsert.run(denyKey, rows.deny);
      return next;
    },
  };
};

export const createSettingsStore = (options: SettingsStoreOptions): SettingsStore => {
  const select = options.db.prepare('SELECT value FROM settings WHERE key = ?');
  const upsert = options.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  const base = defaults(options.reposDir, options.sharedFolder ?? defaultShared());
  const value = (row: string): unknown => select.get(row)?.['value'];
  const getAgents = (): AgentSpec[] => parseAgents(select.get(agentsKey)?.['value']);
  return {
    ...fluxRows(base, value, upsert),
    getAgents,
    setAgents: (agents) => {
      upsert.run(agentsKey, JSON.stringify(agents));
      return agents;
    },
    getChainAgents: () => parseChainAgents(value(chainAgentsKey)),
    setChainAgents: (names) => {
      upsert.run(chainAgentsKey, JSON.stringify(names));
    },
    ...routingRow(value, upsert),
    seedDefaults: () => {
      const saved = getAgents();
      const upgraded = saved.map((agent) => upgradeHelpAgent(agent));
      if (upgraded.some((agent, i) => agent !== saved[i])) {
        upsert.run(agentsKey, JSON.stringify(upgraded));
      }
      if (select.get(seededKey) !== undefined) return;
      upsert.run(seededKey, '1');
      const agents = getAgents();
      if (!agents.some((agent) => agent.name === helpAgentSpec.name)) {
        upsert.run(agentsKey, JSON.stringify([helpAgentSpec, ...agents]));
      }
    },
  };
};
