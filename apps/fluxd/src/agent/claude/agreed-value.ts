import type { AgentStart, PayingSignIn, RoutingSignIn } from '../agent.ts';
import { SignInChangedError } from '../sign-in-changed-error.ts';
import type { Box } from './box.ts';
import { describeAddress } from './describe-address.ts';
import { settingsFiles } from './settings-files.ts';
import { signInEntries } from './sign-in-entries.ts';

// The value, right now, of something that was agreed to. Gone means that something else would
// pay, unasked, and another address would get the person's sign-in.
export const agreedValue = async (
  one: PayingSignIn | RoutingSignIn,
  env: AgentStart['env'],
  box: Box,
): Promise<string> => {
  const { name, from, file } = one;
  const fromFile = from !== 'environment' && file !== undefined;
  const settings = fromFile ? await settingsFiles.read({ from, file }, box) : [];
  const places = from === 'environment' ? [{ env }] : settings;
  const values = places
    .flatMap((place) => signInEntries(place, from))
    .flatMap(([set, value]) => (set === name ? [value] : []));
  const isRoute = one.kind === 'address' || one.kind === 'proxy';
  const value = values.find((each) => {
    if (!isRoute) return true;
    const { hash } = describeAddress(each, box.key);
    return hash !== undefined && hash === one.hash;
  });
  if (value === undefined) throw new SignInChangedError(name);
  return value;
};
