import type { PayingSignIn, RoutingSignIn } from '../agent.ts';
import { signInNames } from './sign-in-names.ts';
import { signInSettings } from './sign-in-settings.ts';

type Kind = (PayingSignIn | RoutingSignIn)['kind'];

const { key, cloud, headers, address, cloudAddress, other, proxy, trust, cloudLogin } = signInNames;

const listed = new Map<string, Kind>([
  ...key.map((name) => [name, 'key'] as const),
  ...cloud.map((name) => [name, 'cloud'] as const),
  ...headers.map((name) => [name, 'headers'] as const),
  ...[...address, ...cloudAddress].map((name) => [name, 'address'] as const),
  ...proxy.map((name) => [name, 'proxy'] as const),
  ...[...other, ...trust, ...cloudLogin].map((name) => [name, 'other'] as const),
  // These are settings of their own and not variables.
  ...Object.values(signInSettings)
    .flat()
    .map((name) => [name, 'other'] as const),
  ['apiKeyHelper', 'key'],
  ['customHeadersHelper', 'headers'],
]);

// They name a model, what is logged, or a tool.
const harmless =
  /^(?:ANTHROPIC_(?:MODEL|SMALL_FAST_MODEL|DEFAULT_\w+|CUSTOM_MODEL_OPTION\w*|LOG|BETAS)|CLAUDE_CODE_USE_(?:POWERSHELL_TOOL|COWORK_PLUGINS))$/u;

// What a name does to the sign-in, or undefined for one that has nothing to do with it. Goes by
// the beginning of the name as well: a cloud that a later release adds must not pass unseen.
export const signInKind = (name: string): Kind | undefined => {
  const known = listed.get(name);
  if (known !== undefined || harmless.test(name)) return known;
  if (name.startsWith('CLAUDE_CODE_USE_')) return 'cloud';
  // One for each service of that cloud, and one for all.
  if (name.startsWith('AWS_ENDPOINT_URL')) return 'address';
  const suspect = name.startsWith('ANTHROPIC_') || /^CLAUDE_CODE_SKIP_\w+_AUTH$/u.test(name);
  if (!suspect) return undefined;
  return name.endsWith('_BASE_URL') ? 'address' : 'other';
};
