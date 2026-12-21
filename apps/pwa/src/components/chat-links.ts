import type { VNode } from 'vue';
import { h } from 'vue';

import { sharedLinks } from '../markdown/shared-links.ts';
import { sessionLinks } from './session-links.ts';

// Functional components for a timeline row's links, so each tree is built inside its own render,
// where the links inject: `RichText` is the agent's Markdown with the shared folder's paths as
// links (shared-links.ts); `SessionLink` names a session by its title and opens it
// (session-links.ts), plain text where no links are provided. Its title is the session list's,
// so a rename shows; `fallback` names one this device does not list, else its short id.

const RichText = (p: { text: string }): VNode => sharedLinks.render(p.text);

const SessionLink = (p: { session: string; fallback?: string }): VNode => {
  const links = sessionLinks.use().value;
  const text = sessionLinks.name(links, p.session, p.fallback);
  if (links === null) return h('span', { class: 'session-link' }, text);
  return h(
    'a',
    {
      class: 'session-link',
      href: links.href(p.session),
      onClick: (event: MouseEvent) => {
        // A modified click is the browser's (a new tab from the href); a plain one stays here.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        links.open(p.session);
      },
    },
    text,
  );
};

export const chatLinks: { RichText: typeof RichText; SessionLink: typeof SessionLink } = {
  RichText,
  SessionLink,
};
