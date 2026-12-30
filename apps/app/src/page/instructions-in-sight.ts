import type { KeptInstructions } from './instructions-draft.ts';
import type { SettingInSight } from './setting-in-sight.ts';

// As the protocol counts them: more is not taken.
const most = 64 * 1024;

export interface InstructionsInSight {
  text: string;
  // What is saved for it: a text of spaces only is none.
  meant: string | null;
  // By how many characters it is too long.
  tooMany: number;
  isUnsaved: boolean;
  // Someone has saved something else than what this text was written over. `text` is `null` if they
  // took it away.
  theirs: { text: string | null } | undefined;
}

// The field, and whether what is in force has changed behind its back.
export const instructionsInSight = (
  kept: KeptInstructions | null,
  { value, change }: Pick<SettingInSight<'instructions'>, 'value' | 'change'>,
): InstructionsInSight => {
  const text = kept?.text ?? value ?? '';
  const meant = text.trim() === '' ? null : text;
  const isUnsaved = meant !== value;
  const seen = change?.is === 'failed' ? kept?.before : kept?.over;
  return {
    text,
    meant,
    tooMany: Math.max(0, text.length - most),
    isUnsaved,
    theirs: kept !== null && isUnsaved && value !== seen ? { text: value } : undefined,
  };
};
