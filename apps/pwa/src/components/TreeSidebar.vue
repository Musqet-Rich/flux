<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';

import { usePhone } from '../composables/usePhone.ts';
import { useSidebarFold } from '../composables/useSidebarFold.ts';
import { useWide } from '../composables/useWide.ts';
import type { Store } from '../store/create-store.ts';
import { daemonLabels } from './daemon-labels.ts';
import SessionTree from './SessionTree.vue';
import TreeButton from './TreeButton.vue';

// The wide screen's way to its sessions (ADR 0042 § 17), at 48rem (768px) and over: the
// session tree in a left sidebar about 280px wide, beside the routed screen. Open, the tree
// button (TreeButton) leads the tree's header, beside the daemon picker, so the sidebar spends
// no column on it; folded, the sidebar is a rail holding only that button and its badge, the
// button folding and unfolding it; the fold is this device's (useSidebarFold). Between 48rem and 64rem a panel
// route (`paned`: Changes, Files, a diff, an editor) takes the whole screen beside it, so the
// sidebar keeps to its rail while one is up, unsaved; the tree button opens it over that for
// the while. From 64rem (useWide) the sidebar, the chat and the pane sit side by side. Hidden
// on a phone, where TreeDrawer is the way; the tree stays mounted, folded or hidden, since it
// keeps the unread counts, and only the shown tree hears the switch chord. On the rail the
// button's name carries the open daemon's label, the tree's header and its picker being folded
// away. A window narrowed to a phone's width with the focus in here hands it to the drawer's
// tree button, the way to the same tree there.

const props = defineProps<{
  store: Store;
  active: string | null;
  paned: boolean;
}>();
defineEmits<{ select: [session: string]; create: []; archived: [] }>();

const phone = usePhone();
const wide = useWide();
const saved = useSidebarFold();
const squeezed = computed(() => props.paned && !wide.value);
// Opened over the squeeze by the button; gone with the squeeze.
const peek = ref(false);
watch(squeezed, () => {
  peek.value = false;
});
const folded = computed(() => (squeezed.value ? !peek.value : saved.value));
const toggle = (): void => {
  if (squeezed.value) peek.value = !peek.value;
  else saved.value = !saved.value;
};
// The button moves between the rail and the tree's header as the sidebar folds and unfolds,
// whatever folded it (the button, a pane, Back, a resize), so the focus it had follows it there:
// looked at before the render takes the old one away, given after it draws the new one.
watch(folded, () => {
  if (document.activeElement?.id !== 'sidebar-tree-button') return;
  void nextTick(() => {
    document.querySelector<HTMLElement>('#sidebar-tree-button')?.focus();
  });
});

const daemon = computed(() => {
  const { activeDaemon, daemons } = props.store.state;
  if (!folded.value || activeDaemon === null) return null;
  return daemonLabels(daemons).get(activeDaemon) ?? null;
});

const root = ref<HTMLElement | null>(null);
// The frame the hand-over waits for, cancelled if the sidebar goes first; and skipped if the
// window turned wide again before it came, the drawer's button then being hidden.
let frame: number | null = null;
watch(
  phone,
  async (on) => {
    if (!on || root.value?.contains(document.activeElement) !== true) return;
    // Each media query reports on its own, the header's perhaps after this one: by the next
    // frame all have, and the drawer's button is drawn.
    await nextTick();
    if (frame !== null) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = null;
      if (!phone.value) return;
      document.querySelector<HTMLElement>('#drawer-tree-button')?.focus();
    });
  },
  { flush: 'sync' },
);
onBeforeUnmount(() => {
  if (frame !== null) cancelAnimationFrame(frame);
});

const needsYou = ref(0);
const unread = ref(0);
const badge = (count: number, unseen: number): void => {
  needsYou.value = count;
  unread.value = unseen;
};
// A row's "release" or "resume all" (`sessions.release`, tree-action.ts).
const release = (session: string | null): void => {
  void props.store.release(session);
};
</script>

<template>
  <aside v-show="!phone" ref="root" class="sidebar" :class="{ folded }">
    <div v-if="folded" class="rail">
      <TreeButton
        id="sidebar-tree-button"
        :needs-you="needsYou"
        :unread="unread"
        :daemon="daemon"
        :aria-expanded="false"
        aria-controls="tree-sidebar"
        @click="toggle"
      />
    </div>
    <div v-show="!folded" id="tree-sidebar" class="panel">
      <SessionTree
        :store="store"
        :active="active"
        :attention-capable="store.state.attentionCapable"
        :hears-chord="!phone"
        :shown="!phone && !folded"
        @select="$emit('select', $event)"
        @create="$emit('create')"
        @archived="$emit('archived')"
        @release="release"
        @badge="badge"
      >
        <template #lead>
          <TreeButton
            v-if="!folded"
            id="sidebar-tree-button"
            :needs-you="needsYou"
            :unread="unread"
            :aria-expanded="true"
            aria-controls="tree-sidebar"
            @click="toggle"
          />
        </template>
      </SessionTree>
    </div>
  </aside>
</template>

<style scoped>
.sidebar {
  flex: none;
  width: 17.5rem;
  min-height: 0;
  display: flex;
  border-right: 1px solid var(--border);
  background: var(--panel);
}

.sidebar.folded {
  width: auto;
}

.rail {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 0.25rem;
}

.panel {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
</style>
