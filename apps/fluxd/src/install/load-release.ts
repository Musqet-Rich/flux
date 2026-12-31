import { join } from 'node:path';

import { StartError } from '../start-error.ts';
import { downloadRelease } from '../update/download-release.ts';
import type { FromElsewhere } from '../update/find-release.ts';
import { releaseSource } from '../update/release-source.ts';
import { type SignedRelease, signedRelease } from '../update/signed-release.ts';
import { tryVersion } from '../update/try-version.ts';
import { updateLimits } from '../update/update-limits.ts';

export interface ToLoadRelease extends FromElsewhere {
  readonly version: string;
  readonly keys: readonly string[];
  // The temp folder of this installation.
  readonly into: string;
  readonly env: NodeJS.ProcessEnv;
}

export interface LoadedRelease {
  readonly release: SignedRelease;
  // Has all its files, each as it was signed.
  readonly folder: string;
}

// curl loads the script by these, and Node goes by none of them unless it is told to.
const proxyIn = (env: NodeJS.ProcessEnv): string => {
  const name = ['HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy'].find(
    (one) => (env[one] ?? '') !== '',
  );
  return name === undefined || env['NODE_USE_ENV_PROXY'] === '1'
    ? ''
    : ` ${name} is set here. curl goes by it, and fluxd does not.`;
};

const refusal = ({ version, env }: ToLoadRelease, why: 'not_trusted' | 'unreachable'): StartError =>
  new StartError(
    why === 'unreachable'
      ? `fluxd ${version} could not be loaded. Nothing was installed. Check the connection, then type the same line again.${proxyIn(env)}`
      : `What was loaded is not fluxd ${version} as it was signed. Nothing was installed.`,
  );

// Loads this very version, holds it against what was signed, and starts it once to have it say which one
// it is. Nothing of it is installed yet. Throws a StartError that says why it cannot be.
export const loadRelease = async (order: ToLoadRelease): Promise<LoadedRelease> => {
  const { version, keys, into, env, source = releaseSource } = order;
  const limits = { ...updateLimits, ...order.limits };
  const { signal } = new AbortController();
  const asked = await signedRelease({ version, source, keys, within: limits.small, signal });
  if (!asked.ok) throw refusal(order, asked.why);
  const { release } = asked;
  const loaded = await downloadRelease({ release, into, signal, source, limits });
  if (!loaded.ok) {
    if (loaded.why !== 'not_stored') throw refusal(order, loaded.why);
    throw new StartError(
      `The disk with ${into} did not take fluxd (${loaded.code}). Nothing was installed.`,
    );
  }
  const wrong = await tryVersion({
    node: process.execPath,
    file: join(loaded.folder, 'fluxd.mjs'),
    version,
    env,
    within: limits.trial,
    signal,
  });
  if (wrong !== undefined) {
    throw new StartError(`fluxd ${version} does not start here. ${wrong} Nothing was installed.`);
  }
  return { release, folder: loaded.folder };
};
