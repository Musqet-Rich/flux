import type { SessionRow } from '@flux/protocol';

import { cutText } from '../cut-text.ts';
import { quotedName } from '../session/quoted-name.ts';

const longest = 120;

// The title of a session in the words of Flux. An agent may have given it.
export const shownTitle = ({ title }: Pick<SessionRow, 'title'>): string =>
  quotedName(title.length > longest ? `${cutText(title, longest)}…` : title);
