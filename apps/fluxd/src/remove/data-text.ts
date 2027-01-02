import type { DataToTake } from './data-to-take.ts';
import { linesOf } from './lines-of.ts';
import { stayingText } from './staying-text.ts';
import type { DataTaken } from './take-data.ts';
import { visible } from './visible.ts';

// All of them, as one of these can be the only copy of a password.
const withIgnored = (ignored: readonly string[]): string =>
  ignored.length === 0
    ? ''
    : `, with what git ignores in it: ${ignored.map((name) => visible(name)).join(', ')}`;

const foreignHead = 'These stay, as they are not from fluxd, or are links:';
const disksHead = 'At these another disk is mounted. They stay, and nothing on them is touched:';

// What goes and what stays, each by its whole path, and none left out.
const plan = (its: DataToTake): string =>
  [
    'This is deleted for good:',
    `  the box in ${visible(its.data)}: its key and its pairing with your devices and other boxes, and all sessions with their whole history, attachments and notes`,
    ...its.aside.map(
      (folder) => `  the box that was set aside in ${visible(folder)}, with all of that`,
    ),
    ...its.emptied.map((folder) => `  ${visible(folder)}, in which no box is left`),
    ...its.going.map(
      ({ folder, ignored }) => `  the worktree ${visible(folder)}${withIgnored(ignored)}`,
    ),
    ...its.begun.map(
      ({ folder, ignored }) =>
        `  ${visible(folder)}, a worktree whose removal had begun before${withIgnored(ignored)}`,
    ),
    ...its.half.map(
      (folder) =>
        `  ${visible(folder)}, a worktree that fluxd had begun to make, in which no agent has worked`,
    ),
    '  fluxd itself, and its service if it has one',
    ...stayingText.plain(its.staying),
    ...stayingText.withDisk(its.staying),
    ...linesOf('Your shared files stay:', its.files === undefined ? [] : [its.files]),
    ...linesOf(foreignHead, its.foreign),
    ...linesOf(disksHead, its.disks),
    'Your repos and all branches stay too, and what Claude Code itself keeps of its chats.',
  ].join('\n');

const question = (data: string): string =>
  `Delete all of this, in ${visible(data)} and beside it? It cannot be undone.\nType yes to delete it. Anything else changes nothing:`;

const where = ({ plan: { data }, isThere, mounts }: DataTaken): string[] => [
  ...(isThere ? [`What stays is in ${visible(data)}.`] : []),
  ...(isThere || mounts.includes(data) ? [] : [`${visible(data)} is gone.`]),
  ...linesOf('A disk is mounted at these, so the folders stay, with no box in them:', mounts),
];

const end = (taken: DataTaken): string[] => {
  const { plan: its, isThere, foreign, disks, mounts } = taken;
  return [
    'fluxd and its data are removed.',
    ...where(taken),
    ...linesOf('Your shared files are still there:', its.files === undefined ? [] : [its.files]),
    ...linesOf(foreignHead, foreign),
    ...linesOf(disksHead, disks),
    ...(its.link === undefined || isThere || mounts.includes(its.data)
      ? []
      : [`${visible(its.link)} is a link to it, and leads nowhere now. Delete it yourself.`]),
    ...linesOf(
      'Your other boxes still list it. To take it off there, type this at one of them, or remove it in the app under Settings, Devices:',
      its.ids.map((id) => `fluxd members remove ${id}`),
    ),
  ];
};

export const dataText = { plan, question, end } as const;
