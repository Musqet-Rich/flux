import type { SignInFound, SignInPlace } from '../agent.ts';
import { NoSignInAnswerError } from '../no-sign-in-answer-error.ts';
import { askProgram } from '../ask-program.ts';
import type { Box } from './box.ts';
import { holdSignIn } from './hold-sign-in.ts';
import { namesAccount } from './names-account.ts';
import { parseJson } from '../parse-json.ts';
import { quiet } from './quiet.ts';
import { record } from '../record.ts';
import { settingsFile } from './settings-file.ts';

export interface SignInStatus {
  readonly signedIn: boolean;
  // It says no, and that may only mean that the keychain did not answer.
  readonly isUnsure?: true;
  // Left out also when Claude names something that is not an account.
  readonly account?: SignInFound['account'];
}

export interface AskSignInStatus {
  readonly program: string;
  readonly box: Box;
  // See `privateFolder`.
  readonly privateFolder: string;
  readonly withinMs: number;
  // Whether Claude keeps its sign-in in a keychain here. Else it is in a file, and no is no.
  readonly hasKeychain?: boolean;
  // Gives the question up.
  readonly signal?: AbortSignal;
}

// Only what fits an account in every part. Anything odd means that something else signs in, from
// a place Flux does not know.
const paysOf = (status: Readonly<Record<string, unknown>>): 'subscription' | 'api' | undefined => {
  const { authMethod, apiProvider, apiKeySource = 'none' } = status;
  const madeAtLogin = apiKeySource === '/login managed key';
  if (apiProvider !== 'firstParty' || (apiKeySource !== 'none' && !madeAtLogin)) return undefined;
  if (authMethod === 'claude.ai') return 'subscription';
  return authMethod === 'api_key' && madeAtLogin ? 'api' : undefined;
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
  {
    program,
    box,
    privateFolder,
    withinMs,
    signal,
    hasKeychain = process.platform === 'darwin',
  }: AskSignInStatus,
): Promise<SignInStatus> => {
  const { env, settings } = await holdSignIn({ ...place, agreed: { beside: [] } }, box);
  const file = await settingsFile(
    { ...settings, env: { ...settings.env, ...quiet } },
    privateFolder,
  );
  // The option has to come first. When nobody is signed in it answers as well, with exit code 1.
  const args = [`--settings=${file.path}`, 'auth', 'status', '--json'];
  const options = { folder: place.folder, env: { ...env, ...quiet }, withinMs, signal };
  try {
    const { output, ended } = await askProgram(program, args, options);
    const status = record(parseJson(output));
    const { loggedIn } = status;
    if (typeof loggedIn !== 'boolean') throw new NoSignInAnswerError();
    const account = loggedIn && ended ? accountIn(status) : undefined;
    // A keychain that is locked or fails gives the very same answer as none signed in. After signing
    // out, though, Claude has no account written down any more.
    if (!loggedIn && hasKeychain && (await namesAccount({ ...place, env }))) {
      return { signedIn: false, isUnsure: true };
    }
    return { signedIn: loggedIn, ...(account && { account }) };
  } finally {
    await file.remove();
  }
};
