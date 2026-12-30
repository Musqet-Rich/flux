import { useState } from 'react';

import type { Attached } from '../files/attached-files.ts';
import { asItIsText } from '../files/as-it-is-text.ts';
import { whyNoFiles } from '../files/why-no-files.ts';
import { whyNotYet } from '../files/why-not-yet.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useWatched } from './useWatched.ts';

export interface MessageFiles {
  all: readonly Attached[];
  // Why none can be added.
  why: string | undefined;
  // Said below them: why the message cannot go, why what was tried did nothing, or how some go.
  said: string | undefined;
  // Whether the message can go with these.
  isReady: boolean;
  add: (files: readonly File[]) => void;
  remove: (id: string) => void;
}

export interface FilesFor {
  parts: Pick<AppParts, 'connection' | 'attached'>;
  // A session, or `''` for the one that is not there yet.
  place: string;
  box: string | undefined;
}

// The files beside what is written.
export const useFiles = ({
  parts: { connection, attached },
  place,
  box,
}: FilesFor): MessageFiles => {
  const all = useWatched(attached.of(place));
  const why = whyNoFiles(useWatched(connection), box);
  const [isTried, setIsTried] = useState(false);
  const notYet = whyNotYet(all);
  // What was added for one box may be for another by now. With no line it waits, as a message does.
  const isElsewhere = all.length > 0 && why !== undefined && connection.now().state === 'ready';
  return {
    all,
    why,
    said: isElsewhere ? why : (notYet ?? (isTried ? why : undefined) ?? asItIsText(all)),
    isReady: notYet === undefined && !isElsewhere,
    add: (files) => {
      setIsTried(why !== undefined);
      if (why === undefined && files.length > 0) attached.add(place, files);
    },
    remove: (id) => {
      attached.remove(place, id);
    },
  };
};
