import { existsSync } from 'node:fs';
import { join } from 'node:path';

// `pnpm fluxd <command>`: a command for the fluxd that `pnpm start` runs. Without one, fluxd would
// start by itself here and go to the public relay.

const built = join(import.meta.dirname, '../apps/fluxd/dist/index.mjs');
if (process.argv.length < 3) {
  console.error(
    'Say what to do, such as `corepack pnpm fluxd pair`. To start Flux: `corepack pnpm start`.',
  );
  process.exitCode = 2;
} else if (existsSync(built)) {
  await import(built);
} else {
  console.error('Flux is not built yet. Run `corepack pnpm run build` first.');
  process.exitCode = 1;
}
