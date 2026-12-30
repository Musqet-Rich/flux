import type { SessionsView } from '../connection/session-list.ts';
import type { Value } from '../connection/value-list.ts';
import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { Trouble } from '../line/trouble.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { LineText } from '../page/line-text.ts';
import { lineText } from '../page/line-text.ts';
import { missingText } from '../page/missing-text.ts';
import { troubleText } from '../page/trouble-text.ts';
import { valuesNow } from '../page/values-now.ts';
import { useWatched } from './useWatched.ts';

// A pretend box has no such thing.
const none: Watched<Trouble> = watched<Trouble>({ state: 'none' });

// What to say of the line, and in place of the open session if that is not in the list.
export const useLineText = (
  parts: Pick<AppParts, 'connection' | 'trouble'>,
  view: SessionsView,
  values: readonly Value[],
  isDeleted = false,
): { text: LineText; missing: string | undefined } => {
  const line = useWatched(parts.connection);
  const trouble = troubleText(useWatched(parts.trouble ?? none), (box) =>
    valuesNow.boxName(values, box),
  );
  return { text: lineText(line, view, trouble), missing: missingText(line, view, isDeleted) };
};
