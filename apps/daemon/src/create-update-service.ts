import type { Ephemeral } from '@flux/protocol';

import type { HostTransport } from './connect-relay.ts';
import type { UpdateService } from './handler-context.ts';
import { selfUpdateMarker } from './self-update-marker.ts';
import { applyUpdate } from './update/apply-update.ts';
import { checkUpdate } from './update/check-update.ts';
import { version } from './version.ts';

// Builds the self-update service the `daemon.update` handler drives (ADR 0022). `transport` and
// `stop` are getters because both are created after this in the composition root; `apply` closes
// over them and only runs when an RPC arrives, by which point they exist. A dev build (null
// distDir) is refused in the handler and guarded again here, so nothing installs over a source
// checkout. The real fetch and process exit are wired here so `apply-update` stays testable.

export interface UpdateServiceConfig {
  distDir?: string | null;
  releaseRepo?: string;
  // Where the self-update marker is left for the daemon this one restarts into (ADR 0042 § 20).
  dataDir?: string;
}

export const createUpdateService = (
  config: UpdateServiceConfig,
  transport: () => HostTransport,
  stop: () => Promise<void>,
): UpdateService => {
  const distDir = config.distDir ?? null;
  // The swap is done by the time the daemon stops: the next start is this update's, and the
  // writes a nudge sequence holds are delivered after it rather than dropped.
  const stopForUpdate = (): Promise<void> => {
    if (config.dataDir !== undefined) selfUpdateMarker.write(config.dataDir, new Date());
    return stop();
  };
  const apply = (target: string): void => {
    if (distDir === null) return;
    void applyUpdate({
      target,
      fetch: (url) => globalThis.fetch(url),
      emit: (data: Ephemeral) => void transport().broadcast({ kind: 'ephemeral', data }),
      stop: stopForUpdate,
      exit: (code) => process.exit(code),
      distDir,
      ...(config.releaseRepo === undefined ? {} : { repo: config.releaseRepo }),
    });
  };
  // Discovery + verify-only dry-run over the real fetch and repo; production verifies against the
  // vendored trusted keys (no `keys` override). Never applies, never writes distDir.
  const check = (): ReturnType<UpdateService['check']> =>
    checkUpdate({
      current: version,
      distDir,
      fetch: (url) => globalThis.fetch(url),
      ...(config.releaseRepo === undefined ? {} : { repo: config.releaseRepo }),
    });
  return { currentVersion: version, distDir, apply, check };
};
