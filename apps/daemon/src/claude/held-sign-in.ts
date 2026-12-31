import { guards } from '@flux/protocol';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { signInNames } from './sign-in-names.ts';

// The settings that keep a session's sign-in and its address the operator's (ADR 0070). Claude
// reads settings from several files. Flux holds these names in the one it passes as `--settings`,
// which outranks a repository's and the environment, so a session's account is always the
// operator's: each name at their own value, from their Claude settings or the daemon's environment,
// else empty. The values in a repository's `.claude/settings.local.json` are not taken over.
// `unset` is the names they did not set, which the commands an agent runs should not see
// (start-settings.ts). An organisation's managed settings outrank all of these.

type Env = NodeJS.ProcessEnv;

export interface HeldSignIn {
  // The settings that name a command, and the variables.
  settings: Record<(typeof signInNames.commands)[number], string> & {
    env: Record<string, string>;
  };
  unset: string[];
}

const { isRecord } = guards;

// A value as Claude uses it: a settings file can hold a number or a yes or no.
const text = (value: unknown): string | undefined =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : undefined;

// The operator's own Claude settings, where Claude itself looks for them.
const ownSettings = (env: Env): Record<string, unknown> => {
  const named = env['CLAUDE_CONFIG_DIR'] ?? '';
  const folder = named === '' ? join(env['HOME'] ?? homedir(), '.claude') : named;
  try {
    const raw = readFileSync(join(folder, 'settings.json'), 'utf8').replace(/^\uFEFF/u, '');
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : {};
  } catch {
    // Missing, or not JSON: Claude takes nothing from it either.
    return {};
  }
};

const off = new Set(['', '0', 'false', 'no', 'off']);

export const heldSignIn = (env: Env): HeldSignIn => {
  const settings = ownSettings(env);
  const set = isRecord(settings['env']) ? settings['env'] : {};
  // Their settings win over the environment, as they do for Claude.
  const own = (name: string): string | undefined => text(set[name]) ?? env[name];
  const held: Record<string, string> = {};
  for (const name of [...signInNames.always, ...signInNames.cloud]) held[name] = own(name) ?? '';
  // Empty, this one means the default folder's login, whatever CLAUDE_CONFIG_DIR says.
  const logins = 'CLAUDE_SECURESTORAGE_CONFIG_DIR';
  held[logins] = own(logins) ?? own('CLAUDE_CONFIG_DIR') ?? '';
  if (signInNames.cloud.some((name) => !off.has((own(name) ?? '').toLowerCase()))) {
    for (const name of signInNames.withCloud) held[name] = own(name) ?? '';
    for (const name of signInNames.withCloudIfSet) {
      const value = own(name);
      if (value !== undefined) held[name] = value;
    }
  }
  for (const upper of signInNames.proxy) {
    const lower = upper.toLowerCase();
    // One spelling set and the other held empty would turn the operator's proxy off.
    held[upper] = own(upper) ?? own(lower) ?? '';
    held[lower] = own(lower) ?? own(upper) ?? '';
  }
  const command = (name: (typeof signInNames.commands)[number]): string =>
    text(settings[name]) ?? '';
  return {
    settings: {
      apiKeyHelper: command('apiKeyHelper'),
      awsAuthRefresh: command('awsAuthRefresh'),
      awsCredentialExport: command('awsCredentialExport'),
      customHeadersHelper: command('customHeadersHelper'),
      gcpAuthRefresh: command('gcpAuthRefresh'),
      proxyAuthHelper: command('proxyAuthHelper'),
      env: held,
    },
    unset: Object.keys(held).filter((name) => own(name) === undefined),
  };
};
