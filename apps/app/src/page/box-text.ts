import { updateText } from '../update/update-text.ts';
import type { BoxRow } from './member-rows.ts';
import { memberRows } from './member-rows.ts';

interface How {
  // The box that the app is connected to, while it is.
  inReach: string | undefined;
  now: number;
}

// Without a line nobody knows whether a box is awake, only when it was last heard from.
const isAwake = ({ box, presence }: BoxRow, { inReach }: How): boolean =>
  inReach !== undefined && (box === inReach || presence?.awake === true);

const howText = (row: BoxRow, how: How): string => {
  if (row.box === how.inReach) return 'Awake, this app is connected to it';
  if (isAwake(row, how)) return 'Awake';
  const last = row.presence?.last;
  const contact =
    last === undefined ? undefined : `last contact ${memberRows.agoText(last, how.now)}`;
  if (how.inReach === undefined) return contact ?? 'not known now';
  return ['Away', contact].filter(Boolean).join(', ');
};

// The line below the name of a box.
const line = (row: BoxRow, how: How): string => {
  const text = [
    howText(row, how),
    row.member?.type === 'limited' ? 'limited' : undefined,
    row.version === undefined ? undefined : `Flux ${row.version}`,
    updateText.offered({ update: row.update?.body, running: row.version }) === undefined ||
    row.update?.body.takenBack === true
      ? undefined
      : 'a newer version is there',
  ]
    .filter(Boolean)
    .join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export const boxText: { isAwake: typeof isAwake; line: typeof line } = { isAwake, line };
