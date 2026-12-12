<script setup lang="ts">
import type { QuietHours } from '@flux/protocol';
import { computed, ref, watch } from 'vue';

// Quiet hours in the Flux form (ADR 0060 § 3), read in the box's own time zone, which the box
// does not report, so the times are labelled "box time". A valid value goes up to the form;
// `problem` tells it why the box would refuse what is typed, so its Save stays off meanwhile.
// The active window and the push delay are not here: the box no longer reads them (ADR 0061 § 4).

const props = defineProps<{ quietHours: QuietHours | null; disabled: boolean }>();
const emit = defineEmits<{
  'update:quietHours': [hours: QuietHours | null];
  problem: [problem: string | null];
}>();

const on = ref(false);
const from = ref('22:00');
const to = ref('07:00');

// The box's value changing under an untouched field (another device saved) shows here.
watch(
  () => props.quietHours,
  (hours) => {
    on.value = hours !== null;
    if (hours !== null) [from.value, to.value] = [hours.from, hours.to];
  },
  { immediate: true },
);

const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;
const problem = computed((): string | null => {
  if (!on.value) return null;
  if (!clock.test(from.value) || !clock.test(to.value)) return 'Enter both quiet hours times.';
  return from.value === to.value ? 'Quiet hours must start and end at different times.' : null;
});
// What a time input says about itself: invalid, and where the reason is.
const aria = computed(() => ({
  'aria-invalid': problem.value !== null,
  'aria-describedby': problem.value === null ? undefined : 'flux-quiet-problem',
}));
watch(problem, (p) => emit('problem', p), { immediate: true });

watch([on, from, to], () => {
  if (problem.value === null) {
    emit('update:quietHours', on.value ? { from: from.value, to: to.value } : null);
  }
});
</script>

<template>
  <fieldset class="quiet">
    <legend>Quiet pushes</legend>
    <label class="row">
      <input v-model="on" type="checkbox" class="quiet-on" :disabled="disabled" />
      <span>Quiet hours: only urgent pushes</span>
    </label>
    <div v-if="on" class="row">
      <label class="row">
        <span>From</span>
        <input id="flux-quiet-from" v-model="from" type="time" v-bind="aria" :disabled="disabled" />
      </label>
      <label class="row">
        <span>to</span>
        <input id="flux-quiet-to" v-model="to" type="time" v-bind="aria" :disabled="disabled" />
      </label>
      <span class="unit">box time</span>
    </div>
    <p v-if="problem !== null" id="flux-quiet-problem" class="problem" role="alert">
      {{ problem }}
    </p>
  </fieldset>
</template>

<style scoped>
.quiet {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  margin: 0.25rem 0;
}

.row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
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
