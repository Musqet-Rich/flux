import type { HeldFile } from './held-file.ts';
import { privateFiles } from './private-files.ts';

const nothing = (): void => {};

const quietly = async (step: () => Promise<void>): Promise<void> => {
  try {
    await step();
  } catch {
    // What is left of it goes when the app is opened the next time.
  }
};

// A file in the browser's own storage for this app, so that no more of it than one part is in memory.
// Nothing if this browser has none: an older Safari, or a private window. Once nobody waits for it any
// more, it goes no further, and takes back what it has done.
export const heldOnDisk = async (late: AbortSignal): Promise<HeldFile | undefined> => {
  const name = crypto.randomUUID();
  let letGo = nothing;
  try {
    late.throwIfAborted();
    letGo = await privateFiles.hold(name);
    late.throwIfAborted();
    const place = await privateFiles.open();
    late.throwIfAborted();
    const file = await place.getFileHandle(name, { create: true });
    const remove = (): Promise<void> => quietly(() => place.removeEntry(name));
    const open = async (): Promise<FileSystemWritableFileStream> => {
      late.throwIfAborted();
      // An older Safari has no such function at all.
      return file.createWritable();
    };
    const writer = await open().catch(async (error: unknown) => {
      await remove();
      throw error;
    });
    return {
      add: (part) => writer.write(part),
      whole: async () => {
        await writer.close();
        return file.getFile();
      },
      // While a part is being written or the file closed, `abort` waits for that, and the file can not be
      // removed before.
      drop: async () => {
        await quietly(() => writer.abort());
        await remove();
        letGo();
      },
    };
  } catch {
    letGo();
    return undefined;
  }
};
