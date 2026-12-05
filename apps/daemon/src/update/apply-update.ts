import type { Ephemeral, UpdateFailReason } from '@flux/protocol';
import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { FetchFn, FetchReleaseResult } from './fetch-release.ts';
import { fetchRelease } from './fetch-release.ts';
import type { VerifyResult } from './verify-manifest.ts';
import { verifyManifest } from './verify-manifest.ts';

// The self-update orchestrator (ADR 0022 § 3): fetch a signed release, verify it, atomically swap
// the running bundle, then stop and exit for the supervisor to restart into the new code. Every
// side effect is injected — fetch, ephemeral emit, the daemon's graceful stop, process exit, the
// install directory — so the whole path is unit-tested with an ephemeral signing key and no real
// network or process exit. ORDERING IS LOAD-BEARING: verify before any swap, the wait for busy
// sessions after the verify (a release that fails it never warns anyone) and before the swap (so
// no agent spawned while waiting runs a newer MCP entry than the daemon serving it), all swaps
// before the exit, and never swap or exit on any failure. Never throws (engineering.md §
// TypeScript).

export interface ApplyUpdateDeps {
  target: string;
  fetch: FetchFn;
  emit: (data: Ephemeral) => void;
  // The wait for busy sessions (ADR 0048), between a verified release and its swap; it reports
  // its own `draining` progress. Absent, the swap follows the verify at once.
  drain?: () => Promise<void>;
  // The swap failed after the wait: the sessions it warned are told the update is off (ADR 0048
  // § 8). Called only once the wait has run, so a failure before it tells no one.
  abandon?: () => void;
  // The daemon's bounded shutdown (ADR 0017); run before exit so in-flight agents stop first.
  stop: () => Promise<void>;
  exit: (code: number) => void;
  // The installed bundle directory (siblings of the running index.mjs); staging and swaps both
  // land here, so every rename stays within one filesystem (see installFiles).
  distDir: string;
  // Trusted keys override for tests; defaults to the vendored set inside verifyManifest.
  keys?: string[];
  // Release repo override (`FLUX_RELEASE_REPO`); defaults to the constant in fetchRelease.
  repo?: string;
}

type VerifyFailReason = Extract<VerifyResult, { ok: false }>['reason'];

// A verifier reason maps onto the wire's failure reason: a malformed manifest reads as a bad
// download, while a bad signature or a bad hash are both a signature failure to the operator (the
// bytes are not what an offline key signed).
const mapVerifyReason = (reason: VerifyFailReason): UpdateFailReason =>
  reason === 'malformed' ? 'download_failed' : 'bad_signature';

// Write every verified file to a temp dir INSIDE the install directory, then rename each over its
// installed path. Staging beside the target keeps every rename on one filesystem: `fs.rename` is
// atomic within a filesystem but throws `EXDEV` across mounts, so staging under the data dir (a
// separate mount on many real deployments — a tmpfs `/tmp`, a `/opt` install) would fail every
// swap. A crash mid-swap therefore leaves either the old or the new file, never a torn one; a file
// already renamed when a later one fails stays in place. Any fs error resolves false (a
// `disk_error`), and the staging dir is always cleaned up.
const installFiles = async (files: Map<string, Uint8Array>, distDir: string): Promise<boolean> => {
  const staging = join(distDir, `.update-${randomUUID()}`);
  const staged = [...files].map(([name, bytes]) => ({ name, bytes, temp: join(staging, name) }));
  try {
    await mkdir(staging, { recursive: true });
    await Promise.all(staged.map((file) => writeFile(file.temp, file.bytes)));
    await Promise.all(staged.map((file) => rename(file.temp, join(distDir, file.name))));
    return true;
  } catch {
    return false;
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {
      // A leftover staging dir costs a little disk until the next update cleans it; nothing else.
    });
  }
};

const fetched = (deps: ApplyUpdateDeps): Promise<FetchReleaseResult> =>
  fetchRelease(deps.target, {
    fetch: deps.fetch,
    ...(deps.repo === undefined ? {} : { repo: deps.repo }),
  });

export const applyUpdate = async (deps: ApplyUpdateDeps): Promise<void> => {
  deps.emit({ type: 'update.progress', phase: 'fetching' });
  const release = await fetched(deps);
  if (!release.ok) {
    deps.emit({ type: 'update.failed', reason: 'download_failed' });
    return;
  }

  deps.emit({ type: 'update.progress', phase: 'verifying' });
  const verified = verifyManifest({
    manifest: release.manifest,
    signature: release.signature,
    files: release.files,
    ...(deps.keys === undefined ? {} : { keys: deps.keys }),
  });
  if (!verified.ok) {
    deps.emit({ type: 'update.failed', reason: mapVerifyReason(verified.reason) });
    return;
  }
  if (verified.version !== deps.target) {
    deps.emit({ type: 'update.failed', reason: 'download_failed' });
    return;
  }

  await deps.drain?.();
  deps.emit({ type: 'update.progress', phase: 'installing' });
  if (!(await installFiles(release.files, deps.distDir))) {
    deps.emit({ type: 'update.failed', reason: 'disk_error' });
    deps.abandon?.();
    return;
  }

  deps.emit({ type: 'update.progress', phase: 'restarting' });
  await deps.stop();
  deps.exit(0);
};
