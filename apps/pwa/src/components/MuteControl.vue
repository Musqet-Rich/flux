<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';

import type { Store } from '../store/create-store.ts';

// Mute pushes for two hours (ADR 0060 § 3): sets the box's `mutedUntil` to now plus two hours,
// and Unmute clears it. Saved at once, not with the form, and only urgent pushes ring meanwhile.
// A mute that has run out reads as off, so a clock ticks while it is shown.

const props = defineProps<{ store: Store }>();

const muteMs = 2 * 60 * 60 * 1000;
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | null = null;
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now();
  }, 30_000);
});
onUnmounted(() => {
  if (timer !== null) clearInterval(timer);
});

const busy = ref(false);
const until = computed((): Date | null => {
  const at = props.store.state.settings?.flux.mutedUntil ?? null;
  return at === null || Date.parse(at) <= now.value ? null : new Date(at);
});
// The time alone today; with the day when it ends on another.
const untilLabel = computed(() => {
  const at = until.value;
  if (at === null) return '';
  const time = at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const today = at.toDateString() === new Date(now.value).toDateString();
  return today ? time : `${at.toLocaleDateString([], { weekday: 'short' })} ${time}`;
});

const set = async (mutedUntil: string | null): Promise<void> => {
  busy.value = true;
  await props.store.saveSettings({ flux: { mutedUntil } });
  now.value = Date.now();
  busy.value = false;
};
// One button whose label turns, so focus stays where the operator pressed.
const toggle = (): Promise<void> =>
  set(until.value === null ? new Date(Date.now() + muteMs).toISOString() : null);
</script>

<template>
  <div class="mute">
    <span class="muted" aria-live="polite">{{
      until === null ? '' : `Pushes muted until ${untilLabel}, except urgent ones`
    }}</span>
    <button
      type="button"
      class="secondary mute-toggle"
      :aria-label="until === null ? 'Mute 2h: mute pushes for two hours' : 'Unmute pushes'"
      :disabled="busy"
      @click="toggle"
    >
      {{ until === null ? 'Mute 2h' : 'Unmute' }}
    </button>
  </div>
</template>

<style scoped>
.mute {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}

.muted {
  color: var(--warn);
}
</style>
