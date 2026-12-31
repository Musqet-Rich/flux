import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { build } from 'tsdown';

import { built } from './built.ts';
import { emptyFolder } from './test/empty-folder.ts';

// The built fluxd loads nothing but itself and what is in Node. Run by `pnpm run e2e`, which builds
// first.

// `ws` can use two packages that are faster, and looks for them in every folder above. A newer Node
// has the same in itself, and then it does not look, so that is taken away here.
const planted = ['bufferutil', 'utf-8-validate'];
const olderNode = `import http from 'node:http'; import buffer from 'node:buffer';
delete http.websocketMask; delete buffer.isUtf8;`;

await test('it loads nothing from the folders above it', { timeout: 60_000 }, async (t) => {
  const folder = await emptyFolder(t);
  await Promise.all(
    planted.map(async (name) => {
      const place = join(folder, 'node_modules', name);
      await mkdir(place, { recursive: true });
      await writeFile(join(place, 'index.js'), `console.log('loaded ${name}');\n`);
    }),
  );
  const saysAt = (file: string): string =>
    execFileSync(
      process.execPath,
      ['--import', `data:text/javascript,${encodeURIComponent(olderNode)}`, file, '--version'],
      { encoding: 'utf8', env: { HOME: folder, PATH: '/usr/bin:/bin' } },
    );

  const place = join(folder, 'one/two');
  await cp(dirname(built('fluxd')), place, { recursive: true });
  assert.match(saysAt(join(place, 'fluxd.mjs')), /^fluxd \S+, a development build\n$/u);

  // The same without what keeps it from looking. If this one loads nothing either, the test above
  // says nothing.
  const other = join(folder, 'one/other');
  await build({
    config: false,
    cwd: join(import.meta.dirname, '../apps/fluxd'),
    entry: { fluxd: 'src/index.ts' },
    outDir: other,
    platform: 'node',
    logLevel: 'silent',
    deps: { alwaysBundle: ['@flux/protocol', 'ws'], onlyBundle: false },
  });
  const said = saysAt(join(other, 'fluxd.mjs'));
  for (const name of planted) assert.ok(said.includes(`loaded ${name}\n`), said);
});
