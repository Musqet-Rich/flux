import type { ComputedRef, InjectionKey } from 'vue';
import { computed, inject, provide } from 'vue';

// How a timeline row names another session and links to it (an `open` card's new session, a
// manager's message's sender) without every component between the session's screens and the
// row passing the session list down: the session's screens provide them (useSessionLinks.ts),
// the row injects them. `title` is undefined for a session this device does not list (archived,
// or not loaded yet), which is then named by what the row knows of it, else its short id. Null
// wherever none are provided.

export interface SessionLinks {
  title: (session: string) => string | undefined;
  href: (session: string) => string;
  open: (session: string) => void;
}

const key: InjectionKey<ComputedRef<SessionLinks | null>> = Symbol('session-links');

const none = computed((): SessionLinks | null => null);

export const sessionLinks: {
  provide: (links: ComputedRef<SessionLinks | null>) => void;
  use: () => ComputedRef<SessionLinks | null>;
  name: (links: SessionLinks | null, session: string, fallback?: string) => string;
} = {
  provide: (links) => {
    provide(key, links);
  },
  use: () => inject(key, none),
  name: (links, session, fallback) => links?.title(session) ?? fallback ?? session.slice(0, 8),
};
