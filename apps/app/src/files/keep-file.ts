import { safeFileName } from './safe-file-name.ts';
import { saveFile } from './save-file.ts';

// How this device keeps a file that the page gives it.
export interface KeepFile {
  // The browser gives nothing to the device unless the person has just pressed something, and a long
  // download is over long after that.
  needsPress: boolean;
  save: (blob: Blob, name: string) => void;
  // For right after a press: the device asks the person where to. Says whether it was given away: they
  // may have left it.
  ask: (blob: Blob, name: string) => Promise<boolean>;
  // For how long after that the browser may still read a file of this size, in milliseconds.
  lasts: (size: number) => number;
}

// Slower than any disk: a megabyte a second, and a minute for the person.
const lasts = (size: number): number => 60_000 + size / 1000;

const save = (blob: Blob, name: string): void => {
  saveFile(blob, name, lasts(blob.size));
};

const ask = async (blob: Blob, name: string): Promise<boolean> => {
  const files = [new File([blob], safeFileName(name), { type: 'application/octet-stream' })];
  try {
    await navigator.share({ files });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return false;
    save(blob, name);
  }
  return true;
};

// `standalone` is what only an iPhone or iPad says, of an app on its home screen. There a link that
// saves a file opens it in place of the app, so the sheet for sharing is the way to its files.
export const keepFile = (device: Navigator): KeepFile => ({
  needsPress: 'standalone' in device && device.standalone === true,
  save,
  ask,
  lasts,
});
