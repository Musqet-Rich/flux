<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';

import { useSeenSeqs } from '../composables/useSeenSeqs.ts';
import { useSessionTree } from '../composables/useSessionTree.ts';
import { useSwitchChord } from '../composables/useSwitchChord.ts';
import { useTreeFolds } from '../composables/useTreeFolds.ts';
import type { Store } from '../store/create-store.ts';
import type { TreeSession } from '../tree/tree-types.ts';
import DaemonPicker from './DaemonPicker.vue';
import Icon from './Icon.vue';
import SessionTreeRow from './SessionTreeRow.vue';

// The session tree (ADR 0042 § 17), the same in the phone's drawer (TreeDrawer) and the wide
// screen's sidebar (TreeSidebar): a header with the host's `lead` (the sidebar's tree button), the
// daemon picker (a daemon is the root of its tree) and New session, a "+" named by its label; the Director's tree, its row first as Home; the rest under an
// Unassigned heading, or, with no `chain` manager, simply the session list; and a foot linking to
// Archived. The model is build-session-tree.ts; this draws it and keeps the device's view: which
// Leads are folded (useTreeFolds, one map for both hosts' trees), and where each session was
// last seen, both per daemon. A row's Release names its session and Resume all names none, both
// meaning `sessions.release`, left to the host as `release`. `attentionCapable` is the box's word
// that it sends `attention`; without it, chips fall back on the session's state. The `row-extra`
// slot is drawn after each row's title. `badge` hands the host the tree button's counts. With
// `hearsChord`, which the host gives only the tree it shows, the device's switch chord steps along
// the rows shown, top to bottom (useSwitchChord). Each row gets the store for its menu
// (TreeRowMenu: "Report to…"). The header and foot stay put and only the rows between them
// scroll, so a long tree keeps New session and Archived in reach. With `shown`, which the host
// gives while the tree is on screen, the open session's row is scrolled into view as the tree
// comes up (its row drawn, which on a launch is after the box's hello) and whenever the open
// session changes (a notification, the chord), only as far as it takes to bring it into sight.

const props = defineProps<{
  store: Store;
  active: string | null;
  attentionCapable?: boolean;
  hearsChord?: boolean;
  shown?: boolean;
}>();
const emit = defineEmits<{
  select: [session: string];
  create: [];
  archived: [];
  release: [session: string | null];
  badge: [needsYou: number, unread: number];
}>();
defineSlots<{
  lead?: () => unknown;
  'row-extra'?: (props: { session: TreeSession }) => unknown;
}>();

const sessions = (): readonly TreeSession[] => props.store.state.sessions;
const daemon = (): string | null => props.store.state.activeDaemon;
const seen = useSeenSeqs(sessions, () => props.active, daemon);
// Shared with the other host's tree (useTreeFolds).
const { folded, fold } = useTreeFolds(props.store);
const tree = useSessionTree(sessions, () => ({
  folded: folded(),
  seen,
  attentionCapable: props.attentionCapable ?? false,
}));

// The tree button's badge, for the host that draws it, since the tree keeps `seen`: how many
// sessions need the operator and how many have something unread.
watch(
  () => [tree.value.needsYou, tree.value.unread] as const,
  ([needsYou, unread]) => {
    emit('badge', needsYou, unread);
  },
  { immediate: true },
);
const list = ref<HTMLElement | null>(null);
// Whether the open session has a row drawn: on a launch onto a session the tree is shown before
// the box's hello brings the rows, so the row's arrival counts as the tree coming up.
const drawn = computed(() => {
  const { rows, unassigned } = tree.value;
  return [...rows, ...unassigned].some((row) => row.session.session === props.active);
});
// Once per showing of each open session, so a fold opening on its row later (a branch held
// open by a "needs you") leaves the operator's own scrolling alone. After the render, so a tree
// just unhidden has its layout and a row just added is there.
let scrolledTo: string | null = null;
watch(
  () => [props.shown === true, drawn.value, props.active] as const,
  async ([shown, isDrawn, active]) => {
    if (!shown) scrolledTo = null;
    if (!shown || !isDrawn || active === null || scrolledTo === active) return;
    scrolledTo = active;
    await nextTick();
    const rows = [...(list.value?.querySelectorAll<HTMLElement>('[data-session]') ?? [])];
    rows.find((row) => row.dataset['session'] === active)?.scrollIntoView({ block: 'nearest' });
  },
  { immediate: true },
);
useSwitchChord(
  () => (props.hearsChord === true ? props.store.state.switchKey : 'off'),
  () => tree.value,
  sessions,
  () => props.active,
  (session) => {
    emit('select', session);
  },
);
</script>

<template>
  <nav class="tree" aria-label="Sessions">
    <header class="top">
      <slot name="lead" />
      <DaemonPicker :store="store" />
      <button
        type="button"
        class="new icon-only"
        aria-label="New session"
        title="New session"
        @click="$emit('create')"
      >
        <Icon name="plus" />
      </button>
    </header>
    <div ref="list" class="list">
      <ul class="rows">
        <SessionTreeRow
          v-for="row in tree.rows"
          :key="row.session.session"
          :row="row"
          :active="row.session.session === active"
          :store="store"
          @select="$emit('select', row.session.session)"
          @fold="fold(row)"
          @act="$emit('release', $event === 'release' ? row.session.session : null)"
        >
          <template #extra><slot name="row-extra" :session="row.session" /></template>
        </SessionTreeRow>
      </ul>
      <h2 v-if="tree.heading" class="heading">Unassigned</h2>
      <ul class="rows">
        <SessionTreeRow
          v-for="row in tree.unassigned"
          :key="row.session.session"
          :row="row"
          :active="row.session.session === active"
          :store="store"
          @select="$emit('select', row.session.session)"
          @fold="fold(row)"
          @act="$emit('release', $event === 'release' ? row.session.session : null)"
        >
          <template #extra><slot name="row-extra" :session="row.session" /></template>
        </SessionTreeRow>
      </ul>
      <p v-if="tree.rows.length === 0 && tree.unassigned.length === 0" class="empty">
        No sessions yet.
      </p>
    </div>
    <footer class="foot">
      <button type="button" class="archived" @click="$emit('archived')">
        <Icon name="archive" />Archived
      </button>
    </footer>
  </nav>
</template>

<style scoped>
.tree {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  background: var(--panel);
}

/* The rows alone scroll, between the header and the foot; a scroll that reaches the end stops
   here rather than moving the page behind. Positioned, so the rows' `.visually-hidden` labels
   (base.css, absolute) scroll and clip with them rather than lengthening the page. */
.list {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.top,
.foot {
  flex: none;
}

.top {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.4rem 0.5rem;
  border-bottom: 1px solid var(--border);
}

.archived {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  background: transparent;
  color: var(--fg);
  padding: 0.4rem 0.6rem;
}

/* Sized like the tree button beside it. */
.new {
  flex: none;
  margin-left: auto;
  background: transparent;
  color: var(--fg);
  font-size: 1.2rem;
  padding: 0.4rem 0.5rem;
}

.rows {
  list-style: none;
  margin: 0;
  padding: 0.25rem;
}

.heading {
  margin: 0.5rem 0.75rem 0;
  font-size: 0.75rem;
  font-weight: 600;
  text-transform: uppercase;
  color: var(--muted);
}

.empty {
  padding: 0 0.75rem;
  color: var(--muted);
}

.foot {
  padding: 0.25rem;
  border-top: 1px solid var(--border);
}

.archived {
  color: var(--muted);
}
</style>
