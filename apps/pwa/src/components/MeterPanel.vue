<script setup lang="ts">
import type { MeterLevel } from '@flux/protocol';
import { computed, ref } from 'vue';

import { useDismiss } from '../composables/useDismiss.ts';
import type { Reading, Thresholds } from '../meter/meter-signals.ts';
import { meterSignals } from '../meter/meter-signals.ts';

// What the header's resource meter shows (ADR 0063 § 15): a dot in the meter's colour, the worst among
// its signals, opening a list of each signal's last reading in its own colour. A signal the
// browser lacks (the heap outside Chromium, the lag of a page hidden all window) shows a dash,
// never 0. It only shows; ResourceMeter runs the sampling.

const props = defineProps<{
  reading: Reading | null;
  level: MeterLevel;
  thresholds: Thresholds;
}>();

const open = ref(false);
const root = ref<HTMLElement | null>(null);
const trigger = ref<HTMLElement | null>(null);
useDismiss(open, root, trigger);

const shown = (value: number | undefined, unit: string): string => {
  if (value === undefined) return '—';
  const rounded = value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
  return `${rounded.toLocaleString()}${unit === '' ? '' : ` ${unit}`}`;
};

const rows = computed(() =>
  meterSignals.signals.map(({ name, label, unit }) => {
    const value = props.reading?.[name];
    return {
      name,
      label,
      text: shown(value, unit),
      level: meterSignals.levelOf(value, props.thresholds[name]),
    };
  }),
);

const words: Record<MeterLevel, string> = { ok: 'fine', amber: 'amber', red: 'red' };
const label = computed(() => `Page health: ${words[props.level]}`);
</script>

<template>
  <div ref="root" class="meter">
    <button
      ref="trigger"
      type="button"
      class="dot-button icon-only"
      :aria-label="label"
      :title="label"
      :aria-expanded="open"
      data-meter
      @click="open = !open"
    >
      <span class="dot" :class="level" :data-level="level" />
    </button>
    <dl v-if="open" class="panel" role="status">
      <template v-for="row in rows" :key="row.name">
        <dt>{{ row.label }}</dt>
        <dd :class="row.level" :data-signal="row.name">{{ row.text }}</dd>
      </template>
    </dl>
  </div>
</template>

<style scoped>
.meter {
  position: relative;
  flex: none;
}

.dot-button {
  background: transparent;
  padding: 0.4rem 0.5rem;
  margin-right: 0.3rem;
  line-height: 1;
}

.dot {
  display: inline-block;
  width: 0.6rem;
  height: 0.6rem;
  border-radius: 50%;
  background: var(--ok);
}

.dot.amber {
  background: var(--warn);
}

.dot.red {
  background: var(--danger);
}

.panel {
  position: absolute;
  right: 0;
  top: 100%;
  z-index: 20;
  margin: 0;
  padding: 0.5rem 0.75rem;
  display: grid;
  grid-template-columns: auto auto;
  gap: 0.2rem 1rem;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  white-space: nowrap;
  font-size: 0.85rem;
}

dt {
  color: var(--muted);
}

dd {
  margin: 0;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

dd.amber {
  color: var(--warn);
}

dd.red {
  color: var(--danger);
}
</style>
