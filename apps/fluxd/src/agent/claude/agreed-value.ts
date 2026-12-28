import type { AgentStart, PayingSignIn, RoutingSignIn } from '../agent.ts';
import { SignInChangedError } from '../sign-in-changed-error.ts';
import type { Box } from './box.ts';
import { describeAddress } from './describe-address.ts';
import { record } from './record.ts';
import { settingsFiles } from './settings-files.ts';
import { settingsText } from './settings-text.ts';

// The value, right now, of something that was agreed to. Gone means that something else would
// pay, unasked, and another address would get the person's sign-in.
export const agreedValue = async (
  one: PayingSignIn | RoutingSignIn,
  env: AgentStart['env'],
  box: Box,
): Promise<string> => {
  const { name, from, file } = one;
  const settings = file === undefined ? {} : await settingsFiles.read({ from, file }, box);
  const isHelper = name === 'apiKeyHelper' || name === 'proxyAuthHelper';
  const inFile = isHelper ? settings[name] : record(settings['env'])[name];
  const value = settingsText(from === 'environment' ? env[name] : inFile);
  if (value === undefined) throw new SignInChangedError(name);
  if (one.kind === 'address' || one.kind === 'proxy') {
    const { hash } = describeAddress(value, box.key);
    if (hash === undefined || hash !== one.hash) throw new SignInChangedError(name);
  }
  return value;
};
