import { oneLine } from './one-line.ts';

// The title that an agent or a person gives a session, as it is written down: one line, and not too much of it.
export const titleGiven = (title: string): string => oneLine(title).replaceAll(/\p{Cc}/gu, ' ');
