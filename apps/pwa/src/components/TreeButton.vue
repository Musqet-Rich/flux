<script setup lang="ts">
import { computed } from 'vue';

import Icon from './Icon.vue';

// The tree button (ADR 0042 § 17), the same in the phone's header (TreeDrawer) and the wide
// screen's sidebar (TreeSidebar: leading the tree's header, or alone on the rail folded): the
// tree icon, badged with how many sessions need the
// operator, or a dot instead when none does but something is unread, both counts on its name.
// What it opens is the host's: its `aria-*` attributes and click fall through to the button.
// `daemon`, the open daemon's label, joins its name where nothing else on screen shows it (the
// sidebar folded to its rail).

const props = defineProps<{ needsYou: number; unread: number; daemon?: string | null }>();

const label = computed(() => {
  const parts = ['Session tree'];
  if (props.daemon !== undefined && props.daemon !== null) parts.push(props.daemon);
  if (props.needsYou > 0) parts.push(`${String(props.needsYou)} need you`);
  if (props.unread > 0) parts.push(`${String(props.unread)} unread`);
  return parts.join(', ');
});
</script>

<template>
  <button type="button" class="tree-button icon-only" :aria-label="label" :title="label">
    <Icon name="tree" />
    <span v-if="needsYou > 0" class="badge" aria-hidden="true">{{ needsYou }}</span>
    <span v-else-if="unread > 0" class="unseen" aria-hidden="true" />
  </button>
</template>

<style scoped>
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
</style>
