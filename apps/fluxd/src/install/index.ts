import { buildStamp } from '@flux/protocol';

import { runInstall } from './run-install.ts';

// Entry point of the installer, which is inside `install.sh`. It installs the version that it was built
// with, from the one place that has the releases. No word and no variable changes that.
await runInstall({ version: buildStamp.version, temp: import.meta.dirname });
