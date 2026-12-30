import { reasonOf } from '../chat/reason-of.ts';
import { filesText } from '../details/files-text.ts';
import type { Download } from './downloads.ts';
import { sizeText } from './size-text.ts';

const percent = ({ has, size }: Pick<Download, 'has' | 'size'>): string =>
  `${String(size === 0 ? 0 : Math.min(99, Math.floor((has / size) * 100)))}%`;

const failures: ReadonlyMap<string, string> = new Map([
  ['not_found', filesText.gone],
  ['no_room', 'This browser ran out of room. Nothing of the file was kept.'],
  ['not_kept', 'This browser could not keep the file.'],
  ['changed', 'The file keeps changing on its box. Try again once it is finished.'],
]);

const failure = ({ size, code = '' }: Download): string =>
  code === 'no_place'
    ? `This browser gave no room for a file of ${sizeText(size)}, so nothing was downloaded. Trying again may help. A private window has less room than others.`
    : (failures.get(code) ?? `Not downloaded: ${reasonOf(code)}.`);

// What the button does.
const press = (state: Download['state'] | undefined): string => {
  if (state === 'ready') return 'Save';
  if (state === 'failed') return 'Try again';
  return state === 'done' ? 'Download again' : 'Download';
};

// How it stands, but for how much of it is here.
const standing = (download: Download, isUp: boolean): string => {
  const { state } = download;
  if (state === 'queued') return 'Another file comes first.';
  if (state === 'waits') return 'Its box does not answer. It goes on once it does.';
  if (state === 'ready') return 'It is all here. Save keeps it on this device.';
  if (state === 'done') return 'Downloaded.';
  if (state === 'failed') return failure(download);
  return isUp ? 'Downloading.' : 'There is no connection. It goes on once there is one.';
};

const howMuch = (download: Download): string =>
  `${percent(download)} of ${sizeText(download.size)}`;

export const downloadText: {
  press: typeof press;
  standing: typeof standing;
  howMuch: typeof howMuch;
} = { press, standing, howMuch };
