import { delimiter, join } from 'node:path';

import type { MadeUpBox } from '../made-up-box.ts';
import { onlyHereFirst } from './only-here-first.ts';

type Env = Readonly<Record<string, string>>;

// Nothing of whoever runs this is handed on. A session of V2 has settings of its own in there.
const base = (box: MadeUpBox, programs: string): Env => ({
  HOME: box.env['HOME'] ?? '',
  PATH: [programs, box.env['PATH'] ?? ''].join(delimiter),
  TMPDIR: box.env['TMPDIR'] ?? '',
  NODE_OPTIONS: onlyHereFirst,
});

const daemon = (all: Env, address: string, agent: string): Env => {
  const home = all['HOME'] ?? '';
  return {
    ...all,
    FLUX_DATA_DIR: join(home, '.flux'),
    FLUX_REPOS_DIR: join(home, 'repos'),
    FLUX_RELAY_URL: address,
    FLUX_CLAUDE: agent,
    FLUX_PI: 'no-such-program',
    FLUX_OPENCODE: 'no-such-program',
  };
};

// What the programs of V2 are started with: all of them, and more for its daemon.
export const v2Settings = { base, daemon };
