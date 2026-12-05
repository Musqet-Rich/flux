import { previewUrl } from '@flux/protocol';

// What the Preview tab makes of a session's `previewUrl` (ADR 0044): the address to frame and to
// open in a new tab, the host to show in its bar (with the port, so two lanes' dev servers on one
// box tell apart: `box.tail1234.ts.net:5173`), and whether it can be framed at all. The value came
// from the box, so it is checked again here before it reaches an iframe's `src` or a link.
//
// Only https frames: the PWA is served over https, so the browser blocks an http frame as mixed
// content. Nor does an address on the PWA's own origin, the one case where the sandbox's
// `allow-same-origin` with `allow-scripts` would let the page reach the PWA's storage.

export interface PreviewTarget {
  url: string;
  host: string;
  framable: boolean;
  // Why it cannot be framed; null when it can.
  blocked: 'http' | 'same-origin' | null;
}

const of = (value: string | undefined, ownOrigin: string): PreviewTarget | null => {
  if (!previewUrl.is(value)) return null;
  const url = new URL(value);
  const blocked =
    url.protocol === 'http:' ? 'http' : url.origin === ownOrigin ? 'same-origin' : null;
  return { url: value, host: url.host, framable: blocked === null, blocked };
};

export const previewTarget: { of: typeof of } = { of };
