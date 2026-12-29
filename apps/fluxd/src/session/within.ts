// Whether this was over in time, in milliseconds. If not it goes on, and nobody waits for it here.
// It rejects if that did in time.
export const within = async (doing: Promise<void>, most: number): Promise<boolean> => {
  const late = Promise.withResolvers<boolean>();
  const timer = setTimeout(() => {
    late.resolve(false);
  }, most);
  const inTime = async (): Promise<boolean> => {
    await doing;
    return true;
  };
  try {
    return await Promise.race([inTime(), late.promise]);
  } finally {
    clearTimeout(timer);
  }
};
