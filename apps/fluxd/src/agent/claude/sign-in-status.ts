import { execFile } from 'node:child_process';

import type { SignInFound, SignInPlace } from '../agent.ts';
import { NoSignInAnswerError } from '../no-sign-in-answer-error.ts';
import type { Box } from './box.ts';
import { holdSignIn } from './hold-sign-in.ts';
import { parseJson } from './parse-json.ts';
import { record } from './record.ts';
import { settingsFile } from './settings-file.ts';

export interface SignInStatus {
  readonly signedIn: boolean;
  // Left out also when Claude names something that is not an account.
  readonly account?: SignInFound['account'];
}

export interface AskSignInStatus {
  readonly program: string;
  readonly box: Box;
  // See `privateFolder`.
  readonly privateFolder: string;
  readonly withinMs: number;
}

// With these Claude does not try out a key it finds, and does not update itself.
const quiet = { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' };

const paysOf = (status: Readonly<Record<string, unknown>>): 'subscription' | 'api' | undefined => {
  if (status['authMethod'] === 'claude.ai') return 'subscription';
  const madeAtLogin = status['apiKeySource'] === '/login managed key';
  return status['authMethod'] === 'api_key' && madeAtLogin ? 'api' : undefined;
};

const accountIn = (status: Readonly<Record<string, unknown>>): SignInFound['account'] => {
  const pays = paysOf(status);
  if (pays === undefined) return undefined;
  const { email, orgId: organisation, loginExpiresAt } = status;
  const signedInUntil = Date.parse(String(loginExpiresAt));
  return {
    pays,
    ...(typeof email === 'string' && { email }),
    ...(typeof organisation === 'string' && { organisation }),
    ...(!Number.isNaN(signedInUntil) && { signedInUntil }),
  };
};

// The account signed in to, as Claude itself tells. All else that could sign in is held back
// while it is asked, or it would name that in place of the account. It runs no helper for this.
// What it says is in no error and no log.
export const signInStatus = async (
  place: SignInPlace,
  { program, box, privateFolder, withinMs }: AskSignInStatus,
): Promise<SignInStatus> => {
  const { env, settings } = await holdSignIn({ ...place, agreed: { beside: [] } }, box);
  const file = await settingsFile(
    { ...settings, env: { ...settings.env, ...quiet } },
    privateFolder,
  );
  // The option has to come first. When nobody is signed in it answers as well, with exit code 1.
  const args = [`--settings=${file.path}`, 'auth', 'status', '--json'];
  const options = { cwd: place.folder, env: { ...env, ...quiet }, timeout: withinMs };
  try {
    const text = await new Promise<string>((resolve) => {
      execFile(program, args, options, (_, output) => {
        resolve(output);
      });
    });
    const status = record(parseJson(text));
    const { loggedIn } = status;
    if (typeof loggedIn !== 'boolean') throw new NoSignInAnswerError();
    const account = loggedIn ? accountIn(status) : undefined;
    return { signedIn: loggedIn, ...(account && { account }) };
  } finally {
    await file.remove();
  }
};
