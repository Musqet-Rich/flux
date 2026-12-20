<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import { useBackCloses } from '../composables/useBackCloses.ts';
import { useEscape } from '../composables/useEscape.ts';
import { useModalFocus } from '../composables/useModalFocus.ts';
import type { Store } from '../store/create-store.ts';
import SessionTree from './SessionTree.vue';
import TreeButton from './TreeButton.vue';

// The phone's way to its sessions (ADR 0042 § 17): the tree button (TreeButton, badged with how
// many sessions need the operator, a dot instead when none does but something is unread), and
// the open session's title and state dot, either of which opens the tree as a left drawer, full
// height and 85% wide. No edge swipe: it would fight the browser's back gesture, which instead
// closes it through a history entry of its own (useBackCloses). The drawer is a modal dialog
// (useModalFocus): focus moves in, Tab stays inside, and Back, Escape, a tap on the backdrop, a
// choice or a move elsewhere closes it, giving the focus back to what opened it, or,
// when the screen turned wide and hid that, to the sidebar's tree button (TreeSidebar).
// The tree stays mounted, hidden with the drawer, since it keeps the unread counts and folds.
// `phone` is false on a wide screen, where the host hides this, and only then does this tree
// hear the switch chord; `screen` is the route's name.

const props = defineProps<{
  store: Store;
  active: string | null;
  screen: string;
  phone: boolean;
}>();
const emit = defineEmits<{ select: [session: string]; create: []; archived: [] }>();

const open = ref(false);
const panel = ref<HTMLElement | null>(null);
const needsYou = ref(0);
const unread = ref(0);

const summary = computed(() => props.store.state.sessions.find((s) => s.session === props.active));
const title = computed(() => summary.value?.title ?? 'Sessions');

// Whichever of the two buttons opened it gets the focus back.
let opener: HTMLElement | null = null;
const show = (event: MouseEvent): void => {
  opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  open.value = true;
};
const back = useBackCloses(open);
const close = (): void => {
  back.close();
};
useEscape(close, open);
useModalFocus(
  open,
  panel,
  () => opener,
  () => document.querySelector<HTMLElement>('#sidebar-tree-button'),
);
// A move the drawer did not make (a notification's session) leaves it behind: it shuts, its
// entry left under the move's own (useBackCloses). A wide screen hides this: it shuts, popping
// its history entry, so the next Back is not spent on it; when both land in one flush the move's
// entry is on top, so the flip pops nothing, never the move (useBackCloses checks).
watch(() => [props.active, props.screen] as const, back.drop);
watch(
  () => props.phone,
  () => {
    back.close();
  },
);

const choose = (session: string): void => {
  back.close(() => {
    emit('select', session);
  });
};
const create = (): void => {
  back.close(() => {
    emit('create');
  });
};
const archived = (): void => {
  back.close(() => {
    emit('archived');
  });
};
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
  <div class="phone-tree">
    <TreeButton
      id="drawer-tree-button"
      :needs-you="needsYou"
      :unread="unread"
      aria-haspopup="dialog"
      :aria-expanded="open"
      aria-controls="tree-drawer"
      @click="show"
    />
    <button
      type="button"
      class="here"
      aria-haspopup="dialog"
      :aria-expanded="open"
      aria-controls="tree-drawer"
      @click="show"
    >
      <span class="dot" :class="summary?.state" />
      <span class="title">{{ title }}</span>
      <span v-if="summary !== undefined" class="visually-hidden">, {{ summary.state }}</span>
    </button>
    <div v-show="open" class="backdrop" @click.self="close">
      <div
        id="tree-drawer"
        ref="panel"
        class="drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Sessions"
        tabindex="-1"
      >
        <SessionTree
          :store="store"
          :active="active"
          :attention-capable="store.state.attentionCapable"
          :hears-chord="phone"
          :shown="open"
          @select="choose"
          @create="create"
          @archived="archived"
          @release="release"
          @badge="badge"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.phone-tree {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.4rem 0.25rem 0.4rem 0.5rem;
}

.here {
  flex: 1;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  background: transparent;
  color: var(--fg);
  padding: 0.4rem 0.5rem;
}

.title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dot {
  flex: none;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--muted);
}

.dot.running {
  background: var(--accent);
}

.dot.waiting_user {
  background: var(--warn);
}

.dot.idle {
  background: var(--ok);
}

.backdrop {
  position: fixed;
  inset: 0;
  z-index: 20;
  background: rgb(0 0 0 / 50%);
}

.drawer {
  position: absolute;
  inset: 0 auto 0 0;
  width: 85%;
  display: flex;
  flex-direction: column;
  padding-top: env(safe-area-inset-top);
  padding-bottom: env(safe-area-inset-bottom);
  background: var(--panel);
  border-right: 1px solid var(--border);
  outline: none;
}
</style>
