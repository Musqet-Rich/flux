import type { SessionAccount } from '@flux/protocol';
import { guards } from '@flux/protocol';
import type { Stats } from 'node:fs';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// The account Claude Code is logged in as, for the daemon to read at each spawn and with each
// `rate_limit` reading (account/create-account-usage.ts). Only `oauthAccount.emailAddress` and
// `organizationName` are taken from the config; no token is read or kept. The parse is cached on
// the file's path, size and mtime, so a reading costs two stats until a `/login` rewrites it.
// Never throws: a missing or unreadable config is no account.

const { isRecord, isFilledString } = guards;

type Env = NodeJS.ProcessEnv;

// Claude Code's own precedence: a key or bearer token in the environment wins over the login on
// file and is shown as `api_key`; a long-lived OAuth token or a cloud provider names no account
// the box can read, so none is shown. Not seen: an `apiKeyHelper` in settings, or a proxy behind
// ANTHROPIC_BASE_URL, either of which leaves the login on file shown.
const apiKeyVars = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'];
const flagVars = ['CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY'];
const truthy = new Set(['1', 'true', 'yes', 'on']);

const statOf = (path: string): Stats | null => {
  try {
    return statSync(path);
  } catch {
    return null;
  }
};

// Where Claude Code reads its global config, as 2.1.337 resolves it: `.claude.json` (or
// `.claude-custom-oauth.json` under CLAUDE_CODE_CUSTOM_OAUTH_URL) in CLAUDE_CONFIG_DIR when set,
// else in the home directory, never in ~/.claude; unless a legacy `.config.json` in its config
// home (CLAUDE_CONFIG_DIR, else ~/.claude) has content, or is an empty writable file with no
// `.claude.json` beside it. Two of its rarer cases (a case-insensitive filesystem listing, an
// empty read-only file on Linux) are not followed.
const configFile = (env: Env, home: string): string => {
  const dir = env['CLAUDE_CONFIG_DIR'];
  const set = isFilledString(dir);
  const suffix = isFilledString(env['CLAUDE_CODE_CUSTOM_OAUTH_URL']) ? '-custom-oauth' : '';
  const main = join(set ? dir : home, `.claude${suffix}.json`);
  const legacyPath = join(set ? dir : join(home, '.claude'), '.config.json');
  const legacy = statOf(legacyPath);
  if (legacy === null || !legacy.isFile()) return main;
  const wins = legacy.size > 0 || ((legacy.mode & 0o222) !== 0 && statOf(main) === null);
  return wins ? legacyPath : main;
};

// Undefined when the file is there but cannot be read or parsed.
const oauthAccount = (path: string): SessionAccount | null | undefined => {
  let config: unknown;
  try {
    config = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
  const oauth = isRecord(config) ? config['oauthAccount'] : undefined;
  if (!isRecord(oauth) || !isFilledString(oauth['emailAddress'])) return null;
  const org = oauth['organizationName'];
  return {
    kind: 'oauth',
    email: oauth['emailAddress'],
    ...(isFilledString(org) ? { org } : {}),
  };
};

const overridden = (env: Env): SessionAccount | null | undefined => {
  if (apiKeyVars.some((name) => isFilledString(env[name]))) return { kind: 'api_key' };
  if (isFilledString(env['CLAUDE_CODE_OAUTH_TOKEN'])) return null;
  const on = flagVars.some((name) => truthy.has((env[name] ?? '').trim().toLowerCase()));
  return on ? null : undefined;
};

// A config that is there but will not parse (caught mid-write: Claude Code falls back to writing
// it in place) keeps the account last read and is read again next time, so a session's account
// never flickers off and on. A missing config is no account.
export const claudeAccountReader = (env: Env, home: string): (() => SessionAccount | null) => {
  let cached: { key: string; account: SessionAccount | null } | null = null;
  return () => {
    const fixed = overridden(env);
    if (fixed !== undefined) return fixed;
    const path = configFile(env, home);
    const stat = statOf(path);
    if (stat === null) return null;
    const key = `${path}:${stat.size}:${stat.mtimeMs}`;
    if (cached?.key === key) return cached.account;
    const account = oauthAccount(path);
    if (account === undefined) return cached?.account ?? null;
    cached = { key, account };
    return account;
  };
};
