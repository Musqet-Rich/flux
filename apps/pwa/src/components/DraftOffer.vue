<script setup lang="ts">
import type { DraftOffer } from '../store/held-writes.ts';
import { dropReason } from './drop-reason.ts';
import Icon from './Icon.vue';

// The operator's messages the box held and then dropped (ADR 0042 § 20), offered back above the
// composer: Restore puts one back in the box, its files with it, to edit or send as it is;
// Dismiss stops offering it on this device. Another device resending it clears it here too. One
// is restored at a time (its send names one message), so while the box holds one the others'
// Restore is off, and a hint says why.

defineProps<{ offers: DraftOffer[]; restoring: boolean }>();
defineEmits<{ restore: [offer: DraftOffer]; dismiss: [seq: number] }>();

const firstLine = (text: string): string => text.split('\n').find((l) => l.trim() !== '') ?? '';
</script>

<template>
  <p v-if="restoring && offers.length > 0" id="draft-offer-busy" class="busy">
    Send or clear the restored message to restore another.
  </p>
  <div v-for="offer in offers" :key="offer.seq" class="offer" role="status">
    <Icon name="warning" />
    <span class="what">
      <span class="why">Not delivered, {{ dropReason(offer.reason) }}:</span>
      <span class="line">{{ firstLine(offer.text) }}</span>
    </span>
    <button
      type="button"
      class="secondary restore"
      :aria-label="`Restore: ${firstLine(offer.text)}`"
      :disabled="restoring"
      :aria-describedby="restoring ? 'draft-offer-busy' : undefined"
      @click="$emit('restore', offer)"
    >
      <Icon name="restore" /> Restore
    </button>
    <button
      type="button"
      class="secondary icon-only"
      :aria-label="`Dismiss: ${firstLine(offer.text)}`"
      title="Dismiss"
      @click="$emit('dismiss', offer.seq)"
    >
      <Icon name="close" />
    </button>
  </div>
</template>

<style scoped>
.busy {
  margin: 0;
  color: var(--muted);
  font-size: 0.8rem;
}

.offer {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.3rem 0.5rem;
  border-left: 2px solid var(--warn);
  background: var(--panel-2);
  border-radius: var(--radius);
  font-size: 0.8rem;
  color: var(--warn);
}

.what {
  flex: 1;
  min-width: 0;
  display: flex;
  gap: 0.4rem;
}

.why {
  flex: none;
}

.line {
  min-width: 0;
  color: var(--fg);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.offer button {
  flex: none;
  padding: 0.15rem 0.4rem;
  font-size: 0.8rem;
}
</style>
