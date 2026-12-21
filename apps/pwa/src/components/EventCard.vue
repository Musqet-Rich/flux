<script setup lang="ts">
import { chatLinks } from './chat-links.ts';
import type { CardView } from './event-view.ts';

// A card row of the timeline (describe-cards.ts): a managed session's report or a session
// joining the tree. The heading and its marks, the body, then labelled lines. A `rich` card's
// text (a report's) renders as a reply does, Markdown with the shared folder's paths as links
// (shared-links.ts); the rest as plain text with its line breaks kept, a card naming a session
// (an open's) linking its body there (chat-links.ts). The row's tone (EventItem.vue's class)
// colours the edge.

defineProps<{ card: CardView }>();

const { RichText, SessionLink } = chatLinks;
</script>

<template>
  <section class="event-card">
    <header class="head">
      <span class="title">{{ card.title }}</span>
      <span v-for="badge in card.badges" :key="badge" class="badge">{{ badge }}</span>
    </header>
    <RichText v-if="card.rich" class="body" :text="card.body" />
    <p v-else-if="card.session !== undefined" class="body plain">
      <SessionLink :session="card.session" :fallback="card.body" />
    </p>
    <p v-else class="body plain">{{ card.body }}</p>
    <dl v-if="card.lines.length > 0" class="lines">
      <template v-for="line in card.lines" :key="line.label">
        <dt>{{ line.label }}</dt>
        <dd v-if="card.rich"><RichText :text="line.text" /></dd>
        <dd v-else-if="line.session !== undefined" class="plain">
          {{ line.text }} <SessionLink :session="line.session" />
        </dd>
        <dd v-else class="plain">{{ line.text }}</dd>
      </template>
    </dl>
  </section>
</template>

<style scoped>
.event-card {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--border);
  border-left: 3px solid var(--muted);
  border-radius: var(--radius);
  background: var(--panel);
  font-size: 0.85rem;
}

.ok .event-card {
  border-left-color: var(--ok);
}

.warn .event-card {
  border-left-color: var(--warn);
}

.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}

.title {
  font-weight: 600;
}

.badge {
  padding: 0.05rem 0.45rem;
  border-radius: 999px;
  background: var(--panel-2);
  color: var(--muted);
  font-size: 0.75rem;
}

.warn .badge {
  color: var(--warn);
}

.body {
  margin: 0;
}

.plain {
  white-space: pre-wrap;
}

/* Markdown's own paragraph margins would loosen the card; a line keeps to its row. */
.event-card :deep(.markdown > :first-child) {
  margin-top: 0;
}

.event-card :deep(.markdown > :last-child) {
  margin-bottom: 0;
}

.lines {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.15rem 0.6rem;
  margin: 0;
  color: var(--muted);
}

.lines dd {
  margin: 0;
  min-width: 0;
}
</style>
