import { copyFileSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { build, type Rolldown } from 'tsdown';

import config from '../../apps/fluxd/tsdown.config.ts';

const root = join(import.meta.dirname, '../..');

// The second build of tsdown.config.ts in this checkout. Gives the script, and which files it was made of.
export const builtScript = async (
  checkout: string,
  top: string,
): Promise<{ script: string; files: readonly string[] }> => {
  const files: string[] = [];
  const outDir = join(top, crypto.randomUUID());
  const [, installer] = config;
  await build({
    ...installer,
    config: false,
    cwd: join(checkout, 'apps/fluxd'),
    outDir,
    logLevel: 'silent',
    plugins: [
      {
        name: 'which-files',
        moduleParsed({ id }) {
          if (id.startsWith('/')) files.push(id);
        },
      } satisfies Rolldown.Plugin,
      installer?.plugins,
    ],
  });
  return { script: readFileSync(join(outDir, 'install.sh'), 'utf8'), files };
};

// Another checkout with these files of this one.
export const elsewhere = (files: readonly string[], top: string): string => {
  const folder = join(top, 'a signer', 'flux');
  const others = ['apps/fluxd', 'packages/protocol'].flatMap((name) =>
    ['package.json', 'tsconfig.json'].map((file) => join(root, name, file)),
  );
  for (const file of [...files, ...others, join(root, 'tsconfig.base.json')]) {
    const to = join(folder, relative(root, file));
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(file, to);
  }
  mkdirSync(join(folder, 'apps/fluxd/node_modules/@flux'), { recursive: true });
  symlinkSync(
    '../../../../packages/protocol',
    join(folder, 'apps/fluxd/node_modules/@flux/protocol'),
  );
  return folder;
};
