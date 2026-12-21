<script setup lang="ts">
import type { FluxEvent } from '@flux/protocol';
import { computed, shallowRef } from 'vue';

import { currentChoices } from './current-choices.ts';

// The quick replies a top-level session offers for the question in its reply (`flux_choices`,
// ADR 0063 § 3), as a row of buttons above the message box. A tap sends that option as the
// operator's message (`send`); the box beside them stays open, and keeps any focus it has, so typing is
// always the other way to answer. A keyboard press (a click with no pointer, `detail` 0) says so,
// so the box can take the focus back from the button that goes; a tap leaves the focus alone, so
// a phone's closed keyboard stays closed. They go once the operator answers either way, or the
// next turn starts (current-choices.ts), and at once on a tap: the offer tapped is remembered
// until the send fails, so a second tap before the message lands cannot send twice.

const props = defineProps<{
  events: readonly FluxEvent[];
  send: (text: string, keyboard: boolean) => Promise<boolean>;
}>();

const picked = shallowRef<readonly string[] | null>(null);
const options = computed(() => {
  const current = currentChoices(props.events);
  return current === null || current === picked.value ? null : current;
});

const pick = async (option: string, event: MouseEvent): Promise<void> => {
  const offer = options.value;
  if (offer === null) return;
  picked.value = offer;
  if (!(await props.send(option, event.detail === 0)) && picked.value === offer)
    picked.value = null;
};
</script>

<template>
  <div v-if="options !== null" class="choices" role="group" aria-label="Quick replies">
    <!-- mousedown is held back so the message box keeps the focus (and a phone its keyboard). -->
    <button
      v-for="(option, index) in options"
      :key="index"
      type="button"
      class="secondary choice"
      @mousedown.prevent
      @click="pick(option, $event)"
    >
      {{ option }}
    </button>
  </div>
</template>

<style scoped>
.choices {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.choice {
  padding: 0.35rem 0.75rem;
  border-radius: 999px;
  font-size: 0.85rem;
  max-width: 100%;
  overflow-wrap: anywhere;
}
</style>
