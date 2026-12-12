<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import { contextThresholds as t } from './context-thresholds.ts';

// The two context thresholds in the Flux settings form (ADR 0042 § 20): a session's tab is
// marked amber above the first and red above the second, and the box nudges it to save its
// notes and compact at each. Typed in thousands of tokens. The text is kept as typed, so a field
// mid-edit is not rewritten under the caret; each valid number goes up as tokens, and `problem`
// tells the form why the pair would be refused, so its Save stays off meanwhile.

// A box that has not stored a threshold sends none; the field then shows the box's default.
const props = withDefaults(
  defineProps<{ high?: number | undefined; red?: number | undefined; disabled: boolean }>(),
  {
    high: t.defaults.high,
    red: t.defaults.red,
  },
);
const emit = defineEmits<{
  'update:high': [tokens: number];
  'update:red': [tokens: number];
  problem: [problem: string | null];
}>();

const highText = ref(String(t.toThousands(props.high)));
const redText = ref(String(t.toThousands(props.red)));
// The box's value changing under an untouched field (another device saved) shows here.
watch(
  () => props.high,
  (tokens) => {
    if (t.fromThousands(highText.value) !== tokens) highText.value = String(t.toThousands(tokens));
  },
);
watch(
  () => props.red,
  (tokens) => {
    if (t.fromThousands(redText.value) !== tokens) redText.value = String(t.toThousands(tokens));
  },
);

// A field left as the box sent it stands for the box's own number, not its rounding, so a value
// another device set off the thousand (200,400 against 200,600) never reads as a refusal.
const tokensOf = (text: string, stored: number): number | null =>
  text === String(t.toThousands(stored)) ? stored : t.fromThousands(text);
const problem = computed(() =>
  t.problem(tokensOf(highText.value, props.high), tokensOf(redText.value, props.red)),
);
const invalid = computed(() => problem.value !== null);
watch(problem, (p) => emit('problem', p), { immediate: true });

const typed = (which: 'high' | 'red', text: string): void => {
  if (which === 'high') highText.value = text;
  else redText.value = text;
  const tokens = t.fromThousands(text);
  if (tokens === null) return;
  if (which === 'high') emit('update:high', tokens);
  else emit('update:red', tokens);
};
const onInput = (which: 'high' | 'red', event: Event): void => {
  if (event.target instanceof HTMLInputElement) typed(which, event.target.value);
};
</script>

<template>
  <fieldset class="context">
    <legend>Context size marks</legend>
    <label class="level">
      <span class="name amber">Amber above</span>
      <input
        id="flux-context-high"
        type="number"
        inputmode="numeric"
        min="50"
        step="1"
        :value="highText"
        :disabled="disabled"
        :aria-invalid="invalid"
        :aria-describedby="invalid ? 'flux-context-problem' : undefined"
        @input="onInput('high', $event)"
      />
      <span class="unit">k tokens</span>
    </label>
    <label class="level">
      <span class="name red">Red above</span>
      <input
        id="flux-context-red"
        type="number"
        inputmode="numeric"
        min="120"
        step="1"
        :value="redText"
        :disabled="disabled"
        :aria-invalid="invalid"
        :aria-describedby="invalid ? 'flux-context-problem' : undefined"
        @input="onInput('red', $event)"
      />
      <span class="unit">k tokens</span>
    </label>
    <p v-if="problem !== null" id="flux-context-problem" class="problem" role="alert">
      {{ problem }}
    </p>
  </fieldset>
</template>

<style scoped>
.context {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  margin: 0.25rem 0;
}

.level {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}

.name {
  min-width: 6.5rem;
}

.amber {
  color: var(--warn);
}

.red {
  color: var(--danger);
}

.level input {
  width: 6rem;
}

.unit {
  color: var(--muted);
}

.problem {
  color: var(--danger);
  margin: 0;
  font-size: 0.85rem;
}
</style>
