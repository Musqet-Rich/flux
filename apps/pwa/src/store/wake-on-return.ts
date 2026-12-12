// Calls `wake` whenever the operator is likely back and the link may have died meanwhile: the
// page came back to view (`visibilitychange` to visible), was restored from the back-forward
// cache (`pageshow`), or the browser says the network is back (`online`). The connection decides
// what a wake needs (client/wake.ts). Returns the function that removes the listeners.

export const wakeOnReturn = (wake: () => void): (() => void) => {
  const onVisible = (): void => {
    if (document.visibilityState === 'visible') wake();
  };
  // `pageshow` also fires on a page's first load (`persisted` false): only a restore is a return.
  const onRestored = (event: PageTransitionEvent): void => {
    if (event.persisted) wake();
  };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', onRestored);
  window.addEventListener('online', wake);
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('pageshow', onRestored);
    window.removeEventListener('online', wake);
  };
};
