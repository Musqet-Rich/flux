import { releaseSource } from '../update/release-source.ts';
import type { ToInstallFluxd } from './to-install.ts';

// The line that was typed, with this word behind it.
export const lineOf = (
  { version, source = releaseSource }: Pick<ToInstallFluxd, 'version' | 'source'>,
  word: string,
): string =>
  `curl -fsSL --proto '=https' ${source.files}/v${version}/install.sh | sh -s -- ${word}`;
