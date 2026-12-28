import { protocolVersion } from '@flux/protocol';

import { dataFolder } from './data-folder.ts';

// Entry point. There is nothing to run yet: it says where its data would be, and leaves.
console.log(`fluxd, protocol ${protocolVersion}, data folder ${dataFolder(process.env)}`);
