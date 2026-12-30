import { safeFileName } from './safe-file-name.ts';

// Gives a file to the device to keep. As bytes of no kind, so that no browser opens it as a page. So
// long its address stays, in milliseconds, as a browser may read it only a while after the click.
export const saveFile = (blob: Blob, name: string, lasts = 60_000): void => {
  const address = URL.createObjectURL(new Blob([blob], { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = address;
  link.download = safeFileName(name);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(address);
  }, lasts);
};
