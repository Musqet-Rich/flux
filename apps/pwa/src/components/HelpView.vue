<script setup lang="ts">
import type { SessionSummary } from '@flux/protocol';
import type { VNode } from 'vue';
import { computed, ref } from 'vue';

import { useWhenConnected } from '../composables/useWhenConnected.ts';
import { sharedLinks } from '../markdown/shared-links.ts';
import type { Store } from '../store/create-store.ts';
import HelpAsk from './HelpAsk.vue';
import Icon from './Icon.vue';
import { manualOutline } from './manual-outline.ts';

// The Help page (ADR 0063 § 10): "Ask about Flux" on top, then the manual the open daemon ships,
// read with `manual.read` once the box is reachable, after each reconnect and on the reload
// button (a read that failed leaves it loading), so a daemon on
// another version shows its own manual and the app carries no copy. Its `## ` headings are the
// index; a tap scrolls to the heading (no URL fragment: that is the pairing link's). Rendered
// through sharedLinks.render, which off a session has no shared folder to link, so paths stay text.

const props = defineProps<{ store: Store }>();
const emit = defineEmits<{ back: []; created: [session: SessionSummary] }>();

const state = props.store.state;
const reload = (): void => {
  void props.store.refreshManual();
};
useWhenConnected(() => state.status, reload);

const outline = computed(() => {
  const manual = state.manual;
  return manual === null || manual === 'none' ? null : manualOutline.outline(manual.markdown);
});

// The manual is wrapped at a fixed width in its source; soft, it reflows to the screen.
const Markdown = (p: { text: string }): VNode => sharedLinks.render(p.text, true);

const body = ref<HTMLElement | null>(null);
// The room left above a heading scrolled to, the scroller's own padding.
const gap = 12;
// The page's own scroller only: scrollIntoView would also scroll the app's frame around it and
// push the header off a phone's screen.
const scrollTo = (id: string): void => {
  const scroller = body.value;
  const target = scroller?.querySelector(`#${CSS.escape(id)}`);
  if (scroller === null || scroller === undefined || target === null || target === undefined)
    return;
  const offset = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  scroller.scrollTo({ top: scroller.scrollTop + offset - gap });
};
const top = (): void => {
  body.value?.scrollTo({ top: 0 });
};
</script>

<template>
  <section class="help">
    <div class="toolbar">
      <button
        type="button"
        class="secondary icon-only"
        aria-label="Back to sessions"
        title="Back to sessions"
        @click="emit('back')"
      >
        <Icon name="back" />
      </button>
      <h1>Help</h1>
      <button
        v-if="state.manual !== 'none'"
        type="button"
        class="secondary icon-only reload"
        aria-label="Reload the manual"
        title="Reload"
        @click="reload"
      >
        <Icon name="refresh" />
      </button>
    </div>
    <div ref="body" class="body">
      <HelpAsk :store="store" @created="emit('created', $event)" />
      <p v-if="state.manual === 'none'" class="hint">
        This daemon has no manual to show. Update it to read the manual here.
      </p>
      <p v-else-if="outline === null" class="hint">Loading…</p>
      <template v-else>
        <nav v-if="outline.parts.length > 0" class="index" aria-label="Manual contents">
          <h2>{{ outline.title ?? 'Contents' }}</h2>
          <ul>
            <li v-for="part in outline.parts" :key="part.id">
              <button type="button" class="link" @click="scrollTo(part.id)">
                {{ part.title }}
              </button>
            </li>
          </ul>
        </nav>
        <Markdown v-if="outline.intro !== ''" :text="outline.intro" />
        <section v-for="part in outline.parts" :id="part.id" :key="part.id" class="part">
          <div class="head">
            <h2>{{ part.title }}</h2>
            <button type="button" class="link top" @click="top">Contents</button>
          </div>
          <Markdown :text="part.body" />
        </section>
      </template>
    </div>
  </section>
</template>

<style scoped>
.help {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.toolbar {
  flex: none;
  display: flex;
  gap: 0.75rem;
  align-items: center;
  padding: 0.4rem 0.75rem;
  border-bottom: 1px solid var(--border);
}

h1 {
  font-size: 1.1rem;
  margin: 0;
}

/* Positioned, so the inline code's `.visually-hidden` labels (base.css, absolute) scroll and clip
   with the text rather than lengthening the page. */
.body {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  overflow-wrap: anywhere;
}

/* The reading column stays narrow on a wide screen; on a phone it is the whole width. */
.body > * {
  width: 100%;
  max-width: 48rem;
  box-sizing: border-box;
}

.hint {
  color: var(--muted);
  margin: 0;
}

h2 {
  font-size: 1rem;
  margin: 0;
}

.index h2 {
  margin-bottom: 0.4rem;
}

.head {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  margin-bottom: 0.4rem;
}

.reload {
  margin-left: auto;
}

.index ul {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 0.75rem;
  list-style: none;
  margin: 0;
  padding: 0;
}

/* Index entries read as links but are buttons, so a tap scrolls instead of changing the URL. */
.link {
  background: transparent;
  color: var(--accent);
  padding: 0.2rem 0;
  font: inherit;
  text-align: left;
}

.top {
  margin-left: auto;
  color: var(--muted);
  font-size: 0.8rem;
  font-weight: normal;
}
</style>
