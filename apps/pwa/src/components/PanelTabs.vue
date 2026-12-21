<script setup lang="ts">
import { computed } from 'vue';

import type { Route } from '../router/create-router.ts';
import type { Store } from '../store/create-store.ts';
import Icon from './Icon.vue';

// The session panel's strip of tabs (SessionPanel.vue): Changes, Files, Shared (once the box has
// named the folder's root), Preview (from a daemon that has it, `hello.preview`) and Processes
// (ADR 0063 § 14), with a close on a wide screen. On a phone it shows over those five screens
// only, since a diff and the editor have their own Back to where they were opened from. The tabs
// are navigation, not an ARIA tablist: each is a route, the lit one `aria-current`. A diff
// belongs to Changes and the editor to wherever it was opened from, so the parent is the lit one.

type PanelRoute = Extract<
  Route,
  { name: 'changes' | 'files' | 'shared' | 'diff' | 'edit' | 'preview' | 'processes' }
>;
type Tab = 'changes' | 'files' | 'shared' | 'preview' | 'processes';

const props = defineProps<{ store: Store; route: PanelRoute; paned: boolean }>();
const emit = defineEmits<{ go: [to: Route]; close: [] }>();

const sharedShown = computed(() => props.store.state.sharedRoot !== null);
const tabs = computed((): { name: Tab; label: string }[] => [
  { name: 'changes', label: 'Changes' },
  { name: 'files', label: 'Files' },
  ...(sharedShown.value ? [{ name: 'shared' as const, label: 'Shared' }] : []),
  ...(props.store.state.preview ? [{ name: 'preview' as const, label: 'Preview' }] : []),
  { name: 'processes', label: 'Processes' },
]);
const shown = computed(
  () =>
    props.paned ||
    ['changes', 'files', 'shared', 'preview', 'processes'].includes(props.route.name),
);
const lit = computed((): Tab => {
  const r = props.route;
  if (r.name === 'preview' || r.name === 'shared' || r.name === 'processes') return r.name;
  if (r.name === 'files' || (r.name === 'edit' && r.dir !== undefined)) return 'files';
  return 'changes';
});
const open = (tab: Tab): void => {
  const { session } = props.route;
  emit(
    'go',
    tab === 'files' || tab === 'shared' ? { name: tab, session, path: '' } : { name: tab, session },
  );
};
</script>

<template>
  <nav v-if="shown" class="tabs" aria-label="Session panel">
    <button
      v-for="tab in tabs"
      :key="tab.name"
      type="button"
      class="tab"
      :aria-current="lit === tab.name ? 'page' : undefined"
      @click="open(tab.name)"
    >
      {{ tab.label }}
    </button>
    <button
      v-if="paned"
      type="button"
      class="secondary icon-only close"
      aria-label="Close pane"
      title="Close pane"
      @click="emit('close')"
    >
      <Icon name="close" />
    </button>
  </nav>
</template>

<style scoped>
/* Five tabs and the close outrun a 360 px phone: the strip scrolls sideways rather than wrap. */
.tabs {
  flex: none;
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.3rem 0.5rem;
  border-bottom: 1px solid var(--border);
  background: var(--panel);
  overflow-x: auto;
}

/* A tab is text with a line under the lit one, like the session tabs above. */
.tab {
  flex: none;
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  padding: 0.3rem 0.6rem;
  color: var(--muted);
  font: inherit;
  cursor: pointer;
}

.tab[aria-current='page'] {
  color: var(--fg);
  border-bottom-color: var(--accent);
}

.close {
  flex: none;
  margin-left: auto;
}
</style>
