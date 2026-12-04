<script setup lang="ts">
import { reactive, watch } from 'vue';

import { useSeenSeqs } from '../composables/useSeenSeqs.ts';
import { useSessionTree } from '../composables/useSessionTree.ts';
import { useSwitchChord } from '../composables/useSwitchChord.ts';
import type { Store } from '../store/create-store.ts';
import type { TreeAction } from '../tree/tree-action.ts';
import type { TreeRow, TreeSession } from '../tree/tree-types.ts';
import DaemonPicker from './DaemonPicker.vue';
import Icon from './Icon.vue';
import SessionTreeRow from './SessionTreeRow.vue';

// The session tree (ADR 0042 § 17), the same in the phone's drawer (TreeDrawer) and the wide
// screen's sidebar (TreeSidebar): a header with the daemon picker (a daemon is the root of its tree) and New session;
// the field marshal's tree, its row first as Home; the rest under an Unassigned heading, or,
// with no `chain` manager, simply the session list; and a foot linking to Archived. The model
// is build-session-tree.ts; this draws it and keeps the device's view: which generals are
// folded, and where each session was last seen, both per daemon. A row's Release names its session and Resume
// all names none, both meaning `sessions.release`, left to the host as `release`.
// `attentionCapable` is the box's word that it sends `attention`; without it, chips fall back on
// the session's state. The `row-extra` slot is drawn after each row's title. `badge` hands the
// host the tree button's counts. With `hearsChord`, which the host gives only the tree it
// shows, the device's switch chord steps along the rows shown, top to bottom (useSwitchChord).

const props = defineProps<{
  store: Store;
  active: string | null;
  attentionCapable?: boolean;
  hearsChord?: boolean;
}>();
const emit = defineEmits<{
  select: [session: string];
  create: [];
  archived: [];
  release: [session: string | null];
  badge: [needsYou: number, unread: number];
}>();
defineSlots<{ 'row-extra'?: (props: { session: TreeSession }) => unknown }>();

const sessions = (): readonly TreeSession[] => props.store.state.sessions;
const daemon = (): string | null => props.store.state.activeDaemon;
const seen = useSeenSeqs(sessions, () => props.active, daemon);
// The folded generals of each daemon; with none open there is nothing to fold.
const foldedBy = reactive(new Map<string, Set<string>>());
const folded = (): Set<string> => {
  const id = daemon();
  if (id === null) return new Set();
  const known = foldedBy.get(id);
  if (known !== undefined) return known;
  const fresh = new Set<string>();
  foldedBy.set(id, fresh);
  return foldedBy.get(id) ?? fresh;
};
const tree = useSessionTree(sessions, () => ({
  folded: folded(),
  seen,
  attentionCapable: props.attentionCapable ?? false,
}));

// A forced-open branch only drops its fold, so it does not collapse under the operator's thumb
// once its needs-you clears.
const fold = (row: TreeRow): void => {
  const session = row.session.session;
  const set = folded();
  if (!set.delete(session) && row.branch?.forced !== true) set.add(session);
};
// A general gone from its own daemon's list leaves no fold behind; leaving a daemon blanks the
// list with none open, which touches nothing.
watch(
  () => ({ id: daemon(), ids: sessions().map((s) => s.session) }),
  ({ id, ids }) => {
    if (id === null) return;
    const live = new Set(ids);
    const set = folded();
    for (const session of set) if (!live.has(session)) set.delete(session);
  },
);
// The tree button's badge, for the host that draws it, since the tree keeps `seen`: how many
// sessions need the operator and how many have something unread.
watch(
  () => [tree.value.needsYou, tree.value.unread] as const,
  ([needsYou, unread]) => {
    emit('badge', needsYou, unread);
  },
  { immediate: true },
);
useSwitchChord(
  () => (props.hearsChord === true ? props.store.state.switchKey : 'off'),
  () => [...tree.value.rows, ...tree.value.unassigned].map((row) => row.session.session),
  () => props.active,
  (session) => {
    emit('select', session);
  },
);
const act = (session: string, action: TreeAction): void => {
  emit('release', action === 'release' ? session : null);
};
</script>

<template>
  <nav class="tree" aria-label="Sessions">
    <header class="top">
      <DaemonPicker :store="store" />
      <button type="button" class="new" @click="$emit('create')">
        <Icon name="plus" />New session
      </button>
    </header>
    <ul class="rows">
      <SessionTreeRow
        v-for="row in tree.rows"
        :key="row.session.session"
        :row="row"
        :active="row.session.session === active"
        @select="$emit('select', row.session.session)"
        @fold="fold(row)"
        @act="act(row.session.session, $event)"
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
        @select="$emit('select', row.session.session)"
        @fold="fold(row)"
        @act="act(row.session.session, $event)"
      >
        <template #extra><slot name="row-extra" :session="row.session" /></template>
      </SessionTreeRow>
    </ul>
    <p v-if="tree.rows.length === 0 && tree.unassigned.length === 0" class="empty">
      No sessions yet.
    </p>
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
  overflow-y: auto;
  background: var(--panel);
}

.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.4rem 0.5rem;
  border-bottom: 1px solid var(--border);
}

.new,
.archived {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  background: transparent;
  color: var(--fg);
  padding: 0.4rem 0.6rem;
}

.new {
  margin-left: auto;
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
  margin-top: auto;
  padding: 0.25rem;
  border-top: 1px solid var(--border);
}

.archived {
  color: var(--muted);
}
</style>
