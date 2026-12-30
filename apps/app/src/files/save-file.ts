import { safeFileName } from './safe-file-name.ts';

// So long an address stays, as a browser may read it only a while after the click.
const lasts = 60_000;

// Gives a file to the device to keep. As bytes of no kind, so that no browser opens it as a page.
export const saveFile = (blob: Blob, name: string): void => {
  const address = URL.createObjectURL(new Blob([blob], { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = address;
  link.download = safeFileName(name);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(address);
  }, lasts);
};
