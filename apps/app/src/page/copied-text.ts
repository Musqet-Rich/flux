const load = async (read: () => Promise<string>): Promise<Blob> =>
  new Blob([await read()], { type: 'text/plain' });

// Puts a text on the clipboard, and says whether it is there. One that has to be loaded first is promised to
// the browser at once: after a wait it may no longer take it for something that the person asked for.
export const copiedText = async (text: string | (() => Promise<string>)): Promise<boolean> => {
  try {
    if (typeof text === 'string') await navigator.clipboard.writeText(text);
    else if ('ClipboardItem' in globalThis) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': load(text) })]);
    } else await navigator.clipboard.writeText(await text());
    return true;
  } catch {
    return false;
  }
};
