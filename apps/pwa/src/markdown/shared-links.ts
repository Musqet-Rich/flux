import type { ComputedRef, InjectionKey, VNode } from 'vue';
import { computed, inject, provide } from 'vue';

import type { SharedLinks } from './render-markdown.ts';
import { renderMarkdown } from './render-markdown.ts';

// How a rendered message finds the shared folder's links (ADR 0063 § 9.3) without every
// component between the session's screens and the bubble passing them down: the session's
// screens provide them (useSharedLinks.ts), the Markdown in a bubble, a report or a shared file
// injects them; `render` is the renderer with them, for a component's render function, `soft`
// joining a block's lines for a document wrapped at a fixed width (render-markdown.ts). Null wherever none are provided, or while the box's root is unknown, and then
// a path is plain text.

const key: InjectionKey<ComputedRef<SharedLinks | null>> = Symbol('shared-links');

const none = computed((): SharedLinks | null => null);

export const sharedLinks: {
  provide: (links: ComputedRef<SharedLinks | null>) => void;
  use: () => ComputedRef<SharedLinks | null>;
  render: (text: string, soft?: boolean) => VNode;
} = {
  provide: (links) => {
    provide(key, links);
  },
  use: () => inject(key, none),
  render: (text, soft = false) => renderMarkdown(text, inject(key, none).value, soft),
};
