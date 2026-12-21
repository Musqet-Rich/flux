// Saves bytes from the box as a download: an `<a download>` on a blob URL. Used by a file the
// agent offered (FileOffer.vue) and a file in the shared folder (SharedFilesView.vue).

// Long enough for the browser to have started reading the blob before its URL goes; the same
// grace FileSaver.js settled on, since revoking at once breaks the save in some browsers.
const revokeAfterMs = 40_000;

// Types a browser would run rather than save, were it to open the blob URL instead of
// downloading it: the URL is the app's own origin, and the file is the agent's.
// Whole types only, so an Office file's `openxmlformats` type is no script; any `+xml` type
// (XHTML, SVG, Atom and the like) is.
const active =
  /^(?:text\/html|(?:text|application)\/xml|[a-z]+\/[a-z0-9.-]+\+xml|(?:text|application)\/(?:java|ecma)script)$/iu;

export const saveBlob = (data: Blob, name: string): void => {
  const type = active.test(data.type) ? 'application/octet-stream' : data.type;
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, revokeAfterMs);
};
