<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import type { AccountView } from './spend-rows.ts';
import { spendRows } from './spend-rows.ts';

// One account on the Spend page (ADR 0063 § 11): its weekly and 5-hour use, each with its reset
// and projection, the stop line drawn on the weekly bar, and the field that sets it. The stop
// line is the operator's marker and nothing more: saving it changes what this row draws, never
// what a session may do. A window whose reset has passed is the window before's reading, dimmed.
// `save` resolves to whether the box took it; a refusal puts the stored value back in the field,
// so the field never disagrees with the marker.

const props = defineProps<{
  account: AccountView;
  save: (key: string, stopLine: number | null) => Promise<boolean>;
}>();

const text = ref(spendRows.stopLineText(props.account.stopLine));
// A save elsewhere (another device, or this one's answer) shows here unless the field differs.
watch(
  () => props.account.stopLine,
  (now) => {
    text.value = spendRows.stopLineText(now);
  },
);
const invalid = ref(false);

// Compared as the field shows it, so typing back the value already stored sends nothing.
const commit = async (): Promise<void> => {
  const value = spendRows.parseStopLine(text.value);
  invalid.value = value === undefined;
  if (value === undefined) return;
  const typed = value === null ? null : spendRows.stopLinePercent(value);
  if (typed === props.account.stopLine) return;
  if (!(await props.save(props.account.key, value))) {
    text.value = spendRows.stopLineText(props.account.stopLine);
  }
};

// The marker's left edge, pulled in by its own width as it nears the end, so one at 100% stays
// inside the bar.
const markerLeft = (percent: number): string => `calc(${percent}% - ${percent * 0.02}px)`;

const windows = computed(() =>
  [
    { name: 'week', label: 'Weekly', view: props.account.week },
    { name: 'five-hour', label: '5-hour', view: props.account.fiveHour },
  ].flatMap((w) => (w.view === null ? [] : [{ ...w, view: w.view }])),
);
</script>

<template>
  <article class="account" :class="{ past: account.pastStop }">
    <h3 class="label">
      {{ account.label }}
      <span v-if="account.own" class="own">own readings</span>
    </h3>
    <p v-if="windows.length === 0" class="none">No usage readings yet.</p>
    <div
      v-for="w in windows"
      :key="w.name"
      class="window"
      :class="[w.name, { stale: w.view.stale }]"
    >
      <div class="line">
        <span class="name">{{ w.label }}</span>
        <span class="pct">{{ w.view.percent }}</span>
        <span v-if="w.view.stale" class="note">before the last reset</span>
        <span v-else-if="w.view.renew !== ''" class="note">resets in {{ w.view.renew }}</span>
        <span v-if="w.view.projected !== null" class="projected" :class="{ over: w.view.over }">
          → {{ w.view.projected }} at reset{{ w.view.over ? ', over 100%' : '' }}
        </span>
      </div>
      <div class="bar">
        <span class="fill" :style="{ width: `${w.view.fill}%` }" />
        <span
          v-if="w.name === 'week' && account.stopLine !== null"
          class="stop"
          :style="{ left: markerLeft(account.stopLine) }"
          :title="`Stop line ${spendRows.stopLineText(account.stopLine)}%`"
        />
      </div>
    </div>
    <p v-if="account.pastStop" class="past-note">Past the stop line.</p>
    <label class="stop-field">
      <span>Stop line</span>
      <input
        v-model="text"
        class="stop-input"
        :class="{ invalid }"
        inputmode="decimal"
        placeholder="none"
        autocomplete="off"
        :aria-invalid="invalid"
        @change="commit"
      />
      <span>% of the week</span>
    </label>
    <p v-if="invalid" class="error">Above 0 and up to 100, or blank for none.</p>
  </article>
</template>

<style scoped>
.account {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding: 0.6rem 0.75rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--panel);
  min-width: 0;
}

.label {
  margin: 0;
  font-size: 1rem;
  overflow-wrap: anywhere;
}

.own,
.note,
.none,
.stop-field {
  color: var(--muted);
  font-size: 0.85rem;
  font-weight: normal;
}

.none {
  margin: 0;
}

.line {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 0.6rem;
  align-items: baseline;
}

.name {
  min-width: 4rem;
}

.pct {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.projected {
  font-size: 0.85rem;
}

.projected.over,
.error {
  color: var(--danger);
}

.window.stale {
  opacity: 0.5;
}

.bar {
  position: relative;
  height: 0.5rem;
  border-radius: 0.25rem;
  background: var(--panel-2);
  overflow: hidden;
}

.fill {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--accent);
}

.past .week .fill {
  background: var(--warn);
}

/* The marker: a line across the weekly bar at the stop line, never a limit. */
.stop {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  background: var(--fg);
}

.past-note {
  margin: 0;
  color: var(--warn);
  font-size: 0.85rem;
}

.stop-field {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem 0.5rem;
  align-items: center;
}

.stop-input {
  width: 4.5rem;
  padding: 0.25rem 0.4rem;
}

.stop-input.invalid {
  border-color: var(--danger);
}

.error {
  margin: 0;
  font-size: 0.85rem;
}
</style>
