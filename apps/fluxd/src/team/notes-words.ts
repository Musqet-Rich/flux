import { firstOf } from '../notes/first-of.ts';
import { setApart } from './set-apart.ts';

export interface NotesShown {
  readonly text: string;
  readonly path: string;
  // Or those of the Director before this one.
  readonly isOwn: boolean;
  // In characters, as the agent gets them.
  readonly most: number;
}

// Notes in a frame of their own, so that nothing in them can be taken for the words of Flux or the
// operator.
export const notesWords = ({ text, path, isOwn, most }: NotesShown): string => {
  const whole = setApart(text);
  const isCut = whole.length > most;
  const whose = isOwn ? 'your notes from before' : 'the notes of the Director before you';
  return [
    `These are ${whose}, as Flux last read them in \`${path}\`.`,
    isCut ? firstOf(whole, most) : whole,
    ...(isCut ? [`That is only the beginning of them. Read the rest in \`${path}\`.`] : []),
  ].join('\n\n');
};
