<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';

import { useEscape } from '../composables/useEscape.ts';
import type { Store } from '../store/create-store.ts';
import Icon from './Icon.vue';
import SessionTree from './SessionTree.vue';

// The phone's way to its sessions (ADR 0042 § 17): the tree button, badged with how many
// sessions need the operator (a dot instead when none does but something is unread), and the
// open session's title and state dot, either of which opens the tree as a left drawer, full
// height and 85% wide. No edge swipe: it would fight the browser's back gesture. The drawer is a
// modal dialog: focus moves in (to the open session's row, else the drawer), Tab stays inside,
// and Escape, a tap on the backdrop or a choice closes it, giving the focus back to the button.
// The tree stays mounted, hidden with the drawer, since it keeps the unread counts and folds.
// `phone` is false on a wide screen, where the host hides this; an open drawer closes then.

const props = defineProps<{ store: Store; active: string | null; phone: boolean }>();
const emit = defineEmits<{ select: [session: string]; create: []; archived: [] }>();

const open = ref(false);
const trigger = ref<HTMLButtonElement | null>(null);
const panel = ref<HTMLElement | null>(null);
const needsYou = ref(0);
const unread = ref(0);

const summary = computed(() => props.store.state.sessions.find((s) => s.session === props.active));
const title = computed(() => summary.value?.title ?? 'Sessions');
const label = computed(() => {
  const parts = ['Session tree'];
  if (needsYou.value > 0) parts.push(`${String(needsYou.value)} need you`);
  if (unread.value > 0) parts.push(`${String(unread.value)} unread`);
  return parts.join(', ');
});

const close = (): void => {
  if (!open.value) return;
  open.value = false;
  trigger.value?.focus();
};
useEscape(close, open);
watch(
  () => props.phone,
  (phone) => {
    if (!phone) open.value = false;
  },
);
// After the drawer is drawn, so the focus lands on something shown.
watch(open, async (on) => {
  if (!on) return;
  await nextTick();
  const current = panel.value?.querySelector<HTMLElement>('[aria-current="page"]');
  (current ?? panel.value)?.focus();
});

const focusable = 'button:not([disabled]), select, input, textarea, [href]';
// Tab and Shift+Tab wrap inside the drawer, as a modal dialog's do.
const trap = (event: KeyboardEvent): void => {
  const items = [...(panel.value?.querySelectorAll<HTMLElement>(focusable) ?? [])];
  const first = items[0];
  const last = items.at(-1);
  const at = document.activeElement;
  const backOut = at === first || at === panel.value;
  const to = event.shiftKey ? (backOut ? last : undefined) : at === last ? first : undefined;
  if (to === undefined) return;
  event.preventDefault();
  to.focus();
};

const choose = (session: string): void => {
  close();
  emit('select', session);
};
const create = (): void => {
  close();
  emit('create');
};
const archived = (): void => {
  close();
  emit('archived');
};
const badge = (count: number, unseen: number): void => {
  needsYou.value = count;
  unread.value = unseen;
};
// A no-op until S2-14 ships `sessions.release`; the tree only offers it on a held or paused
// row, which a box sends once that slice lands, so nothing reaches here before then.
const release = (): void => {};
</script>

<template>
  <div class="phone-tree">
    <button
      ref="trigger"
      type="button"
      class="tree-button icon-only"
      :aria-label="label"
      :title="label"
      aria-haspopup="dialog"
      :aria-expanded="open"
      aria-controls="tree-drawer"
      @click="open = true"
    >
      <Icon name="tree" />
      <span v-if="needsYou > 0" class="badge" aria-hidden="true">{{ needsYou }}</span>
      <span v-else-if="unread > 0" class="unseen" aria-hidden="true" />
    </button>
    <button type="button" class="here" aria-haspopup="dialog" @click="open = true">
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
        @keydown.tab="trap"
      >
        <!-- attentionCapable: from the box's `hello.attention` once PR #165 puts it on the store. -->
        <SessionTree
          :store="store"
          :active="active"
          :attention-capable="false"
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

.tree-button {
  position: relative;
  flex: none;
  background: transparent;
  color: var(--fg);
  font-size: 1.2rem;
  line-height: 1;
  padding: 0.4rem 0.5rem;
}

/* Tabular digits so a count ticking up does not shake the header. */
.badge {
  position: absolute;
  top: 0;
  right: 0;
  min-width: 2ch;
  padding: 0 0.25rem;
  border-radius: 0.55rem;
  background: var(--danger);
  color: var(--accent-fg);
  font-size: 0.65rem;
  line-height: 1rem;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.unseen {
  position: absolute;
  top: 0.2rem;
  right: 0.2rem;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--accent);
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
