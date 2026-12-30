import { useState } from 'react';

import type { DirectorWords } from '../list/director-words.ts';
import { directorWords } from '../list/director-words.ts';
import { mayDirect } from '../list/may-direct.ts';
import { titleText } from '../list/title-text.ts';
import { underWhom } from '../new/under-whom.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useTeam } from './useTeam.ts';
import { useWatched } from './useWatched.ts';

type Option = string | null | undefined;

export interface DirectorPick extends Pick<DirectorWords, 'about' | 'action'> {
  options: readonly { value: Option; name: string; isOff?: boolean }[];
  // A session, `null` for nobody, or missing until something is chosen that is still there.
  value: Option;
  pick: (value: Option) => void;
  act: () => void;
  // Begins a new session that is to be the Director.
  open: () => void;
}

// Which of the sessions there are is to be the Director.
export const useDirectorPick = ({
  connection,
  places,
  fresh,
  navigation,
}: Pick<AppParts, 'connection' | 'places' | 'fresh' | 'navigation'>): DirectorPick => {
  const { director, stamp } = useTeam({ connection });
  const rows = mayDirect(useWatched(connection.sessions).sessions, director);
  const [chosen, pick] = useState<Option>();
  const next = rows.find(({ session }) => session === chosen);
  const isNobody = chosen === null && director !== undefined;
  return {
    ...directorWords(isNobody ? undefined : (next ?? 'any'), director),
    options: [
      { value: undefined, name: 'Choose a session', isOff: true },
      ...rows.map(({ session, title }) => ({ value: session, name: titleText(title) })),
      ...(director === undefined ? [] : [{ value: null, name: 'Nobody' }]),
    ],
    value: isNobody ? null : next?.session,
    pick,
    act: () => {
      places.direct(next?.session ?? null, stamp);
    },
    open: () => {
      fresh.under.set(underWhom.asDirector);
      navigation.openNew();
    },
  };
};
