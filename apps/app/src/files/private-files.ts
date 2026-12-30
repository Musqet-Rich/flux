// The folder that the browser keeps for this app alone, for files that are being downloaded. No page and
// no person sees it.
const folder = 'downloads';

const open = async (): Promise<FileSystemDirectoryHandle> => {
  const top = await navigator.storage.getDirectory();
  return top.getDirectoryHandle(folder, { create: true });
};

// Has the browser say of this name that somebody uses it, for as long as this page is open and nobody
// calls what it gives back. A page that ends lets go of it by itself.
const hold = async (name: string): Promise<() => void> => {
  const { promise: isOver, resolve: end } = Promise.withResolvers<true>();
  const { promise: isHeld, resolve: held, reject } = Promise.withResolvers<true>();
  const using = async (): Promise<void> => {
    await navigator.locks.request(name, async () => {
      held(true);
      await isOver;
    });
  };
  using().catch(reject);
  await isHeld;
  return () => {
    end(true);
  };
};

const names = async (place: FileSystemDirectoryHandle): Promise<string[]> => {
  const all: string[] = [];
  for await (const name of place.keys()) all.push(name);
  return all;
};

// Deletes what pages that have ended left there. What another page of the app still uses stays.
const clear = async (): Promise<void> => {
  try {
    const place = await open();
    const left = await names(place);
    await Promise.allSettled(
      left.map((name) =>
        navigator.locks.request(name, { ifAvailable: true }, async (lock) => {
          if (lock !== null) await place.removeEntry(name);
        }),
      ),
    );
  } catch {
    // This browser has no such folder, so there is nothing in it.
  }
};

export const privateFiles: { open: typeof open; hold: typeof hold; clear: typeof clear } = {
  open,
  hold,
  clear,
};
