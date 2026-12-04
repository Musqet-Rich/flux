<script setup lang="ts">
import { computed } from 'vue';

import type { IconName } from '../icons/icons.ts';
import type { TreeAction } from '../tree/tree-action.ts';
import { treeAction } from '../tree/tree-action.ts';
import { treeChip } from '../tree/tree-chip.ts';
import type { TreeRow } from '../tree/tree-types.ts';
import { contextMark } from './context-mark.ts';
import Icon from './Icon.vue';

// One row of the session tree (ADR 0042 § 17): the role by indentation and an icon, the title,
// the context mark (§ 20), the unread count, one state chip, and the last report's `status:` on
// one line. The field marshal's row is Home, with a house for its icon. A general carries the
// fold caret, and folded it shows what is beneath as counts in place of its status; a branch
// held open by a "needs you" says so and cannot fold. A held or paused row offers Release, a
// manager paused since restart Resume all (tree-action.ts). The `extra` slot sits after the
// title for a later per-row badge.

const props = defineProps<{ row: TreeRow; active: boolean }>();
defineEmits<{ select: []; fold: []; act: [action: TreeAction] }>();

const icons: Record<string, IconName> = { marshal: 'home', general: 'general', captain: 'task' };
const icon = computed(() => icons[props.row.role]);
const mark = computed(() =>
  contextMark(props.row.session.contextTokens, props.row.session.contextLevel),
);
const action = computed(() => treeAction.of(props.row.chip, props.row.role));
const branch = computed(() => props.row.branch);
const line = computed(() =>
  branch.value?.folded === true ? branch.value.summary : props.row.status,
);
const name = computed(() =>
  props.row.role === 'marshal' ? `Home: ${props.row.session.title}` : props.row.session.title,
);
const foldLabel = computed(() => {
  if (branch.value?.forced === true) return 'Open: something beneath needs you';
  return branch.value?.folded === true ? 'Unfold' : 'Fold';
});
</script>

<template>
  <li class="row" :class="{ active }" :style="{ '--depth': row.depth }">
    <button
      v-if="branch !== null"
      type="button"
      class="caret icon-only"
      :aria-expanded="!branch.folded"
      :aria-label="`${foldLabel} ${row.session.title}`"
      :title="foldLabel"
      :disabled="branch.forced"
      @click="$emit('fold')"
    >
      <Icon :name="branch.folded ? 'forward' : 'expand'" />
    </button>
    <button
      type="button"
      class="open"
      :data-session="row.session.session"
      :aria-current="active ? 'page' : undefined"
      :aria-label="name"
      :title="`${row.session.repo} · ${row.session.head ?? row.session.branch}`"
      @click="$emit('select')"
    >
      <span class="head">
        <Icon v-if="icon !== undefined" :name="icon" />
        <span class="title">{{ row.session.title }}</span>
        <slot name="extra" />
        <span
          v-if="mark !== null"
          class="ctx"
          :class="mark.level"
          role="img"
          :aria-label="mark.label"
          :title="mark.label"
          >{{ mark.text }}</span
        >
        <span v-if="row.unread > 0" class="unread" :aria-label="`${row.unread} new`">
          {{ row.unread }}
        </span>
        <span class="chip" :class="row.chip">{{ treeChip.label(row.chip) }}</span>
      </span>
      <span v-if="line !== null && line !== ''" class="line">{{ line }}</span>
    </button>
    <button v-if="action !== null" type="button" class="act" @click="$emit('act', action)">
      {{ treeAction.label(action) }}
    </button>
  </li>
</template>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0 0.5rem 0 calc(0.5rem + var(--depth) * 1rem);
  border-radius: var(--radius);
}

.row.active {
  background: var(--panel-2);
}

.open {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 0.15rem;
  background: transparent;
  color: var(--fg);
  text-align: left;
  padding: 0.45rem 0.25rem;
}

.head {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  min-width: 0;
}

.title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.line {
  color: var(--muted);
  font-size: 0.8rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.caret,
.act {
  flex: none;
  background: transparent;
  color: var(--muted);
  padding: 0.3rem;
}

.act {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  font-size: 0.8rem;
  color: var(--fg);
  padding: 0.25rem 0.5rem;
}

.chip {
  flex: none;
  font-size: 0.7rem;
  line-height: 1.1rem;
  padding: 0 0.4rem;
  border-radius: 0.55rem;
  border: 1px solid currentColor;
  color: var(--muted);
}

.chip.needs-you,
.chip.paused,
.chip.held {
  color: var(--warn);
}

.chip.crashed,
.chip.down {
  color: var(--danger);
}

.chip.running {
  color: var(--accent);
}

.chip.idle {
  color: var(--ok);
}

/* "With manager" is routed and pending: shown subdued. */
.chip.with-manager {
  border-style: dashed;
}

/* The context mark and unread count, as on the tabs (SessionTabs.vue). */
.ctx {
  flex: none;
  min-width: 0.5rem;
  min-height: 0.5rem;
  padding: 0 0.25rem;
  border-radius: 0.55rem;
  font-size: 0.7rem;
  line-height: 1.1rem;
  font-variant-numeric: tabular-nums;
  color: var(--warn);
  border: 1px solid var(--warn);
}

.ctx.red {
  color: var(--danger);
  border-color: var(--danger);
}

.unread {
  flex: none;
  min-width: 2ch;
  padding: 0 0.3rem;
  font-variant-numeric: tabular-nums;
  border-radius: 0.55rem;
  background: var(--accent);
  color: var(--accent-fg);
  font-size: 0.7rem;
  line-height: 1.1rem;
  text-align: center;
}
</style>
