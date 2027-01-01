type Read = () => Promise<string>;

const load = async (read: Read): Promise<Blob> => new Blob([await read()], { type: 'text/plain' });

// Puts a text on the clipboard, and says whether it is there. One that has to be loaded first is promised to
// the browser at once: after a wait it may no longer take it for something that the person asked for. It is
// not written if it is not wanted any more when it has come.
export const copiedText = async (
  text: string | Read,
  isWanted: () => boolean = () => true,
): Promise<boolean> => {
  const loaded = async (read: Read): Promise<string> => {
    const all = await read();
    if (!isWanted()) throw new DOMException('Not wanted any more', 'AbortError');
    return all;
  };
  try {
    if (typeof text === 'string') await navigator.clipboard.writeText(text);
    else if ('ClipboardItem' in globalThis) {
      await navigator.clipboard.write([
        new ClipboardItem({ 'text/plain': load(() => loaded(text)) }),
      ]);
    } else await navigator.clipboard.writeText(await loaded(text));
    return true;
  } catch {
    return false;
  }
};
