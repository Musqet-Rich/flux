import type { SessionAccount } from '@flux/protocol';
import { guards } from '@flux/protocol';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// The account Claude Code is logged in as, read at each spawn so a `/login` switch shows from the
// next one. Only `oauthAccount.emailAddress` and `organizationName` are taken from the config;
// no token is read or kept. Never throws: a missing or unreadable config is no account.

const { isRecord, isFilledString } = guards;

// Each of these makes the agent authenticate as something other than the claude.ai login on file
// (Claude Code's own precedence): a key or bearer token is shown as `api_key`; a long-lived OAuth
// token or a cloud provider names no account the box can read, so none is shown.
const apiKeyVars = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'];
const unknownVars = [
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
];

const isFilledFile = (path: string): boolean => {
  try {
    const stat = statSync(path);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
};

// Where Claude Code reads its global config (checked against 2.1.337): a legacy `.config.json` in
// its config home (CLAUDE_CONFIG_DIR, else ~/.claude) when one is there, else `.claude.json` in
// CLAUDE_CONFIG_DIR when set, else in the home directory, not in ~/.claude.
const configFile = (env: NodeJS.ProcessEnv, home: string): string => {
  const dir = env['CLAUDE_CONFIG_DIR'];
  const set = dir !== undefined && dir !== '';
  const legacy = join(set ? dir : join(home, '.claude'), '.config.json');
  return isFilledFile(legacy) ? legacy : join(set ? dir : home, '.claude.json');
};

const oauthAccount = (path: string): SessionAccount | null => {
  let config: unknown;
  try {
    config = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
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

export const readClaudeAccount = (env: NodeJS.ProcessEnv, home: string): SessionAccount | null => {
  const filled = (name: string): boolean => isFilledString(env[name]);
  if (apiKeyVars.some((name) => filled(name))) return { kind: 'api_key' };
  if (unknownVars.some((name) => filled(name))) return null;
  return oauthAccount(configFile(env, home));
};
