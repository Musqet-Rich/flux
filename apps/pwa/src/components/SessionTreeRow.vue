<script setup lang="ts">
import { computed } from 'vue';

import type { IconName } from '../icons/icons.ts';
import type { Store } from '../store/create-store.ts';
import { type TreeAction, treeAction } from '../tree/tree-action.ts';
import { treeChip } from '../tree/tree-chip.ts';
import { treeHint } from '../tree/tree-hint.ts';
import type { TreeRole, TreeRow } from '../tree/tree-types.ts';
import { contextMark } from './context-mark.ts';
import Icon from './Icon.vue';
import TreeRowMenu from './TreeRowMenu.vue';

// One row of the session tree (ADR 0042 § 17): the role by indentation and an icon, the title,
// the role's name (Director, Lead or Builder, ADR 0063 § 1; none on a flat row), the context mark (§ 20), the unread count (99+ on screen past 99), one state chip, and the
// box's one line (the last report's `status:`, or with no parent the latest reply's start), with an Unassigned row's hint below it ("was under X", tree-hint.ts). The
// Director's row is Home, with a house for its icon. A Lead carries the fold caret once it has
// children, and folded it shows what is beneath as counts in place of its status; a branch held open by a "needs you" says so, its caret staying focusable but marked
// disabled (the host drops the fold on a tap, so the branch stays open once the needs-you clears).
// A held or paused row offers Release, a manager paused since restart Resume all
// (tree-action.ts). The row's button is named by its content, so a screen reader hears the chip,
// the unread count, the context mark and the status line too. The `extra` slot sits after the
// title for a later per-row badge. The row ends in its menu (TreeRowMenu), which draws itself
// only while the box takes the tree calls and the session has somewhere to go.

const props = defineProps<{ row: TreeRow; active: boolean; store: Store }>();
defineEmits<{ select: []; fold: []; act: [action: TreeAction] }>();

const icons: Partial<Record<TreeRole, IconName>> = {
  director: 'home',
  lead: 'lead',
  builder: 'task',
};
const icon = computed(() => icons[props.row.role]);
// A flat row is outside the tiers and names no role.
const roles: Partial<Record<TreeRole, string>> = {
  director: 'Director',
  lead: 'Lead',
  builder: 'Builder',
};
const roleName = computed(() => roles[props.row.role]);
const mark = computed(() =>
  contextMark(props.row.session.contextTokens, props.row.session.contextLevel),
);
const action = computed(() => treeAction.of(props.row));
const chipLabel = computed(() => treeChip.label(props.row.chip, props.row.session.prWait));
// A Lead with nothing beneath has nothing to fold.
const branch = computed(() =>
  props.row.branch === null || props.row.branch.counts.length === 0 ? null : props.row.branch,
);
const line = computed(() =>
  branch.value?.folded === true ? branch.value.summary : props.row.status,
);
const hint = computed(() =>
  treeHint(props.store.state.sessions, props.store.state.leftUnassigned, props.row.session),
);
const foldLabel = computed(() => {
  const title = props.row.session.title;
  if (branch.value?.forced === true) return `${title} is kept open: something beneath needs you`;
  return `${branch.value?.folded === true ? 'Unfold' : 'Fold'} ${title}`;
});
</script>

<template>
  <li class="row" :class="{ active }" :style="{ '--depth': row.depth }">
    <button
      v-if="branch !== null"
      type="button"
      class="caret icon-only"
      :aria-expanded="!branch.folded"
      :aria-label="foldLabel"
      :title="foldLabel"
      :aria-disabled="branch.forced ? 'true' : undefined"
      @click="$emit('fold')"
    >
      <Icon :name="branch.folded ? 'forward' : 'expand'" />
    </button>
    <button
      type="button"
      class="open"
      :data-session="row.session.session"
      :aria-current="active ? 'page' : undefined"
      :title="`${row.session.repo} · ${row.session.head ?? row.session.branch}`"
      @click="$emit('select')"
    >
      <span class="head">
        <Icon v-if="icon !== undefined" :name="icon" />
        <span class="title"
          ><span v-if="row.role === 'director'" class="visually-hidden">Home: </span
          >{{ row.session.title }}</span
        >
        <span v-if="roleName !== undefined" class="tier">{{ roleName }}</span>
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
        <span v-if="row.unread > 0" class="unread"
          ><template v-if="row.unread > 99"
            ><span aria-hidden="true">99+</span
            ><span class="visually-hidden">{{ row.unread }}</span></template
          ><template v-else>{{ row.unread }}</template
          ><span class="visually-hidden"> new</span></span
        >
        <span class="chip" :class="row.chip">{{ chipLabel }}</span>
      </span>
      <span v-if="line !== null && line !== ''" class="line">{{ line }}</span>
      <span v-if="hint !== null" class="line hint">{{ hint }}</span>
    </button>
    <button v-if="action !== null" type="button" class="act" @click="$emit('act', action)">
      {{ treeAction.label(action) }}
    </button>
    <TreeRowMenu :store="store" :session="row.session" />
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
  flex-wrap: wrap;
  gap: 0.15rem 0.4rem;
  min-width: 0;
}

/* The title takes the room the marks leave (basis 0, so they keep their width first); once it
   is down to a few words the marks wrap under it, the chip at the right, never spilled over the
   row's buttons. */
.title {
  flex: 1 1 0;
  min-width: min(4rem, 100%);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hint {
  font-style: italic;
}

.tier {
  flex: none;
  color: var(--muted);
  font-size: 0.7rem;
}

.line {
  color: var(--muted);
  font-size: 0.8rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.caret[aria-disabled='true'] {
  opacity: 0.5;
  cursor: default;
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

/* Whole unless alone on a line narrower than its text (a long chip beside Resume all). */
.chip {
  flex: none;
  margin-left: auto;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.7rem;
  line-height: 1.1rem;
  padding: 0 0.4rem;
  border-radius: 0.55rem;
  border: 1px solid currentColor;
  color: var(--muted);
}

.chip.needs_you,
.chip.paused,
.chip.paused_since_restart,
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

/* Waiting on a PR (ADR 0058) is idle by choice: shown subdued, with the PR's number. */
.chip.waiting_on_pr {
  border-style: dotted;
}

/* "With manager" is routed and pending: shown subdued. */
.chip.with_manager {
  border-style: dashed;
}

/* The context mark and the unread count. */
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
