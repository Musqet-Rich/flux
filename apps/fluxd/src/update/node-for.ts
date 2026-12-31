import { execFile, type ExecException } from 'node:child_process';
import { join } from 'node:path';

import type { ReleaseManifest } from '../release/read-manifest.ts';
import { type NotPlaced, notPlaced } from './not-placed.ts';

export interface AtProgram {
  // The folder of the program.
  readonly program: string;
  // What fluxd was started with, which has the PATH that it is started with next time too.
  readonly env: NodeJS.ProcessEnv;
}

interface ToAsk extends AtProgram {
  // In milliseconds.
  readonly within: number;
  readonly signal?: AbortSignal;
}

type Manifest = Pick<ReleaseManifest, 'version' | 'node'>;

const whyNot = (
  { code, killed }: ExecException,
  { version, node }: Manifest,
  signal: AbortSignal | undefined,
): NotPlaced => {
  if (signal?.aborted === true) return notPlaced.unreachable(version);
  if (killed === true) {
    return notPlaced.notUsable(
      'A Node on this box does not answer. Check that "node --version" works in a terminal, then try again.',
    );
  }
  // With 1 the starter has looked everywhere. With anything else it did not get so far.
  return code === 1
    ? notPlaced.nodeTooOld(version, node)
    : notPlaced.notUsable(
        'The starter of the installed fluxd did not answer. Install fluxd again.',
      );
};

// The Node that this version would be started with, or why there is none. Only the starter knows, so it
// is asked. That takes it a moment for each Node that it finds.
export const nodeFor = (
  manifest: Manifest,
  { program, env, within, signal }: ToAsk,
): Promise<{ readonly ok: true; readonly node: string } | NotPlaced> =>
  new Promise((resolve) => {
    execFile(
      join(program, 'fluxd'),
      ['service', 'node', manifest.version, manifest.node],
      { cwd: '/', env, encoding: 'utf8', timeout: within, ...(signal && { signal }) },
      (error, stdout) => {
        resolve(
          error === null ? { ok: true, node: stdout.trim() } : whyNot(error, manifest, signal),
        );
      },
    );
  });
