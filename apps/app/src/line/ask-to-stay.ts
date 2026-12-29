// Asks the browser not to clear what is kept here when it runs short of space. Firefox puts that to
// the person. Whatever the answer is, and if there is nobody to ask, the app goes on as before.
export const askToStay = async (): Promise<void> => {
  try {
    await navigator.storage.persist();
  } catch {
    // An old browser, or a page that may not ask.
  }
};
