import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rcFormat } from '@flux/protocol';
import { build } from 'tsdown';

const fluxd = fileURLToPath(new URL('..', import.meta.url));

// A release whose data has a later form than that of this one.
const raised = {
  name: 'raised-format',
  transform: (code: string, id: string): string =>
    id.endsWith('/rc-format.ts')
      ? code.replace(`rcFormat = ${String(rcFormat)};`, `rcFormat = ${String(rcFormat + 1)};`)
      : code,
};

// The text of a program of fluxd's as a build bundles it, for a release with this version. `folder` is an
// empty one.
export const bundle = async (
  entry: string,
  version: string,
  folder: string,
  isRaised = false,
): Promise<string> => {
  await build({
    config: false,
    cwd: fluxd,
    entry: { program: entry },
    platform: 'node',
    outDir: folder,
    deps: { alwaysBundle: ['@flux/protocol', 'ws'], onlyBundle: ['ws'] },
    define: {
      FLUX_BUILD: JSON.stringify({ version, commit: '0123456789abcdef'.repeat(3).slice(0, 40) }),
      'process.env.WS_NO_BUFFER_UTIL': '"1"',
      'process.env.WS_NO_UTF_8_VALIDATE': '"1"',
    },
    plugins: isRaised ? [raised] : [],
    logLevel: 'silent',
  });
  return readFile(join(folder, 'program.mjs'), 'utf8');
};
