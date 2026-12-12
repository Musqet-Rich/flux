// Calls `wake` whenever the operator is likely back and the link may have died meanwhile: the
// page came back to view (`visibilitychange` to visible), was restored from the back-forward
// cache (`pageshow`), or the browser says the network is back (`online`). The connection decides
// what a wake needs (client/wake.ts). Returns the function that removes the listeners.

export const wakeOnReturn = (wake: () => void): (() => void) => {
  const onVisible = (): void => {
    if (document.visibilityState === 'visible') wake();
  };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', wake);
  window.addEventListener('online', wake);
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('pageshow', wake);
    window.removeEventListener('online', wake);
  };
};
