<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';

import { useDismiss } from '../composables/useDismiss.ts';
import type { Store } from '../store/create-store.ts';
import { parentChoices } from '../tree/parent-choices.ts';
import type { TreeSession } from '../tree/tree-types.ts';
import Icon from './Icon.vue';
import { menuKeys } from './menu-keys.ts';

// A tree row's menu (ADR 0042 §§ 15, 17): "Report to…", which lists the managers the session may
// be put under (parent-choices.ts) and re-parents it there with `sessions.setParent`, offered to a
// plain 0025 manager as "Make a general under…", listing only the field marshal; and, for a
// captain, "Unassign", which detaches it to Unassigned (a general cannot be detached). A refusal
// is the store's error, as for every call. Drawn only while the box takes the tree calls
// (`state.hierarchy`) and the session has somewhere to go. The same pattern as SessionMenu: a
// button with `aria-haspopup="menu"` and a `role="menu"` list, closed by Escape (the focus back
// on the button) or a tap elsewhere (useDismiss). Opening, and choosing Report to…, put the
// focus on the list's first item, and the arrow keys walk it (menu-keys.ts); a Tab out of it
// closes it. When the choices run out the menu closes, so it leaves no Escape closer or tap
// listener behind. A pick that takes the menu away (an adopted orphan has nowhere else to go)
// leaves the focus on the session's row in the tree, wherever the row has moved to, or on its new
// parent's row when that is folded; unless the operator has put the focus somewhere meanwhile.

const props = defineProps<{ store: Store; session: TreeSession }>();

const plain = computed(() => props.session.manager === true && props.session.chain !== true);
const choices = computed(() => {
  const { session, parent, chain } = props.session;
  if (!props.store.state.hierarchy) return [];
  return parentChoices(props.store.state.sessions, {
    session,
    ...(parent === undefined ? {} : { parent }),
    chain: chain === true || plain.value,
  });
});
const detachable = computed(
  () =>
    props.store.state.hierarchy &&
    props.session.parent !== undefined &&
    props.session.chain !== true,
);
const items = computed(() => choices.value.length + (detachable.value ? 1 : 0));
const title = computed(() => props.session.title);
const verb = computed(() => (plain.value ? 'Make a general under…' : 'Report to…'));
const picker = computed(() =>
  plain.value ? `Make ${title.value} a general under` : `Report ${title.value} to`,
);

const root = ref<HTMLElement | null>(null);
const trigger = ref<HTMLElement | null>(null);
const menu = ref<HTMLElement | null>(null);
const open = ref(false);
const picking = ref(false);
useDismiss(open, root, trigger);
watch(
  () => items.value,
  (count) => {
    if (count === 0) open.value = false;
  },
);
const focusFirst = async (): Promise<void> => {
  await nextTick();
  menuKeys.first(menu.value);
};
// Picking with nothing left to pick goes back to the menu's own items, the focus on the first.
watch(
  () => choices.value.length,
  (count) => {
    if (count > 0 || !picking.value) return;
    picking.value = false;
    if (open.value) void focusFirst();
  },
);
const toggle = (): void => {
  open.value = !open.value;
  picking.value = false;
  if (open.value) void focusFirst();
};
const reportTo = (): void => {
  picking.value = true;
  void focusFirst();
};
const leave = (event: FocusEvent): void => {
  const to = event.relatedTarget;
  if (to instanceof Node && root.value?.contains(to) !== true) open.value = false;
};
// The session's row button in `tree`, the same tree whichever list it now sits in.
const rowIn = (tree: Element | null, session: string): HTMLElement | undefined =>
  [...(tree?.querySelectorAll<HTMLElement>('button.open') ?? [])].find(
    (b) => b.dataset['session'] === session,
  );
const pick = async (parent: string | null): Promise<void> => {
  const { session } = props.session;
  const tree = root.value?.closest('nav') ?? null;
  open.value = false;
  trigger.value?.focus();
  await props.store.setParent(session, parent);
  await nextTick();
  if (trigger.value?.isConnected === true) return;
  // Only when the focus went with the menu, not where the operator has since put it.
  const at = document.activeElement;
  if (at !== null && at !== document.body) return;
  // Folded under its new parent, the row is not drawn: the parent's is.
  (rowIn(tree, session) ?? rowIn(tree, parent ?? ''))?.focus();
};
</script>

<template>
  <div v-if="items > 0" ref="root" class="menu-root" @focusout="leave">
    <button
      ref="trigger"
      type="button"
      class="trigger icon-only"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-label="`Menu for ${title}`"
      :title="`Menu for ${title}`"
      @click="toggle"
    >
      <Icon name="menu" />
    </button>
    <div
      v-if="open"
      ref="menu"
      class="menu"
      role="menu"
      :aria-label="picking ? picker : title"
      @keydown="menuKeys.onKey"
    >
      <template v-if="!picking">
        <button v-if="choices.length > 0" type="button" role="menuitem" @click="reportTo">
          {{ verb }}
        </button>
        <button v-if="detachable" type="button" role="menuitem" @click="void pick(null)">
          Unassign
        </button>
      </template>
      <template v-else>
        <button
          v-for="c in choices"
          :key="c.session"
          type="button"
          role="menuitem"
          :data-parent="c.session"
          @click="void pick(c.session)"
        >
          <Icon :name="c.parent === undefined ? 'home' : 'general'" />{{ c.title }}
        </button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.menu-root {
  position: relative;
  flex: none;
}

.trigger {
  background: transparent;
  color: var(--muted);
  padding: 0.3rem;
}

.menu {
  position: absolute;
  right: 0;
  top: calc(100% + 0.25rem);
  z-index: 2;
  min-width: 10rem;
  max-width: 16rem;
  display: flex;
  flex-direction: column;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: 0 4px 16px rgb(0 0 0 / 40%);
  overflow: hidden;
}

.menu button {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: transparent;
  color: var(--fg);
  border-radius: 0;
  text-align: left;
  padding: 0.6rem 0.9rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.menu button:hover,
.menu button:focus-visible {
  background: var(--panel-2);
}
</style>
