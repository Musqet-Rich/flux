import { join } from 'node:path';

import { forgetDetails } from './details/forget-details.ts';
import type { BoxAttachments } from './open-attachments.ts';
import { openAttachments } from './open-attachments.ts';
import type { BoxDetails } from './open-details.ts';
import { openDetails } from './open-details.ts';
import type { Search } from './search/open-search.ts';
import { openSearch } from './search/open-search.ts';

export type BesideLog = Pick<BoxDetails, 'details' | 'close'> &
  Pick<BoxAttachments, 'attachments'> & {
    // Deletes what there is of a session that is about to be erased (1-log, 3.7), in small steps, for as
    // long as it may go. Rejects if some of it cannot be deleted.
    // Whatever else has something that is found by the session has its line in here. The files of its
    // messages are not: they go once the log has no such session any more, as others may have them too.
    readonly forget: (session: string, mayGo: () => boolean) => Promise<void>;
    readonly search: Search;
  };

// What a box keeps of its sessions outside the log (1-log, 2.1).
export const openBesideLog = (
  folder: string,
  options: Parameters<typeof openAttachments>[1],
): BesideLog => {
  const { details, close } = openDetails(folder, options);
  const files = openAttachments(folder, options);
  const { store, warn } = options;
  const search = openSearch({ path: join(folder, 'search.db'), store, warn });
  return {
    details,
    attachments: files.attachments,
    forget: async (session, mayGo) => {
      await forgetDetails(details, session, mayGo);
    },
    search,
    close: () => {
      search.close();
      files.close();
      return close();
    },
  };
};
