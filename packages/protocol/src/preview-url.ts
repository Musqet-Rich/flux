// A session's Preview URL (protocol.md § 7 `sessions.setPreview`, ADR 0044): the address of the
// operator's own tunnel or private network that the Preview tab frames, such as a Tailscale Serve
// `https://box.tailnet.ts.net:5173`. Flux never fetches it; the device's browser does. So the
// guard only keeps out what a browser should not be pointed at from here: anything but `https:`
// or `http:` (a `javascript:` or `data:` URL, say), no host, credentials in the URL, surrounding
// whitespace, and more than `maxLength` characters. `http:` is accepted because the operator may
// still open it in a new tab, though an https PWA cannot frame it (mixed content).

const maxLength = 2048;

const parse = (value: string): URL | null => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

// `https:` and `http:` are special schemes, which the URL parser refuses without a host, so a
// parsed one always has one.
const isPreviewUrl = (value: unknown): value is string => {
  if (typeof value !== 'string' || value.length > maxLength || value !== value.trim()) return false;
  const url = parse(value);
  return (
    url !== null &&
    (url.protocol === 'https:' || url.protocol === 'http:') &&
    url.username === '' &&
    url.password === ''
  );
};

export const previewUrl: { is: typeof isPreviewUrl; maxLength: number } = {
  is: isPreviewUrl,
  maxLength,
};
