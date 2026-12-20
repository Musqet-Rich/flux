<script setup lang="ts">
import { reactive } from 'vue';

import type { SignalName } from '../meter/meter-signals.ts';
import { meterSignals } from '../meter/meter-signals.ts';
import type { MeterThresholds } from '../meter/meter-thresholds.ts';
import { meterThresholds } from '../meter/meter-thresholds.ts';

// The resource meter's marks (ADR 0063 § 15), one amber and one red per signal, in this
// device's settings: the header's dot turns amber when any signal is above its amber mark and
// red above its red one. Each valid pair applies as it is typed, with no Save and no reload,
// like the device's other choices; the text is kept as typed, so a field mid-edit is not
// rewritten under the caret, and a pair that would be refused says why beside it.

const props = withDefaults(defineProps<{ thresholds?: MeterThresholds }>(), {
  thresholds: () => meterThresholds.shared,
});

type Which = 'amber' | 'red';

const typedAs = (name: SignalName): Record<Which, string> => {
  const marks = props.thresholds.current.value[name];
  return { amber: String(marks.amber), red: String(marks.red) };
};
const text = reactive<Record<SignalName, Record<Which, string>>>({
  lagMs: typedAs('lagMs'),
  domNodes: typedAs('domNodes'),
  eventsPerSecond: typedAs('eventsPerSecond'),
  messages: typedAs('messages'),
  heapMb: typedAs('heapMb'),
});
const problems = reactive<Partial<Record<SignalName, string>>>({});

const onInput = (name: SignalName, which: Which, event: Event): void => {
  if (!(event.target instanceof HTMLInputElement)) return;
  text[name][which] = event.target.value;
  const typed = text[name];
  const problem = props.thresholds.set(name, {
    amber: typed.amber.trim() === '' ? Number.NaN : Number(typed.amber),
    red: typed.red.trim() === '' ? Number.NaN : Number(typed.red),
  });
  if (problem === null) Reflect.deleteProperty(problems, name);
  else problems[name] = problem;
};
</script>

<template>
  <fieldset class="marks">
    <legend>Resource meter marks</legend>
    <p class="hint">The header's dot turns amber or red when this page is above a mark.</p>
    <div v-for="signal in meterSignals.signals" :key="signal.name" class="signal">
      <span class="name">{{ signal.label }}</span>
      <label class="level">
        <span class="amber">Amber</span>
        <input
          type="number"
          inputmode="decimal"
          min="0"
          :value="text[signal.name].amber"
          :data-mark="`${signal.name}-amber`"
          :aria-invalid="problems[signal.name] !== undefined"
          @input="onInput(signal.name, 'amber', $event)"
        />
      </label>
      <label class="level">
        <span class="red">Red</span>
        <input
          type="number"
          inputmode="decimal"
          min="0"
          :value="text[signal.name].red"
          :data-mark="`${signal.name}-red`"
          :aria-invalid="problems[signal.name] !== undefined"
          @input="onInput(signal.name, 'red', $event)"
        />
      </label>
      <span class="unit">{{ signal.unit }}</span>
      <p v-if="problems[signal.name] !== undefined" class="problem" role="alert">
        {{ problems[signal.name] }}
      </p>
    </div>
  </fieldset>
</template>

<style scoped>
.marks {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  margin: 0;
}

.hint {
  color: var(--muted);
  margin: 0;
  font-size: 0.85rem;
}

.signal {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3rem 0.6rem;
}

.name {
  min-width: 9rem;
}

.level {
  display: flex;
  gap: 0.3rem;
  align-items: center;
}

.level input {
  width: 5.5rem;
}

.amber {
  color: var(--warn);
}

.red {
  color: var(--danger);
}

.unit {
  color: var(--muted);
}

.problem {
  flex-basis: 100%;
  color: var(--danger);
  margin: 0;
  font-size: 0.85rem;
}
</style>
