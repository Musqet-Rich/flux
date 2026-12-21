<script setup lang="ts">
import type { CardView } from './event-view.ts';

// A card row of the timeline (describe-cards.ts): a managed session's report or a session
// joining the tree. The heading and its marks, the body as the agent wrote it (line breaks
// kept, never parsed as Markdown: it is free text for a person), then labelled lines. The row's
// tone (EventItem.vue's class) colours the edge.

defineProps<{ card: CardView }>();
</script>

<template>
  <section class="event-card">
    <header class="head">
      <span class="title">{{ card.title }}</span>
      <span v-for="badge in card.badges" :key="badge" class="badge">{{ badge }}</span>
    </header>
    <p class="body">{{ card.body }}</p>
    <dl v-if="card.lines.length > 0" class="lines">
      <template v-for="line in card.lines" :key="line.label">
        <dt>{{ line.label }}</dt>
        <dd>{{ line.text }}</dd>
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
  white-space: pre-wrap;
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
  white-space: pre-wrap;
}
</style>
