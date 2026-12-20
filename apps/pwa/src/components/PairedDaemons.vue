<script setup lang="ts">
import { computed, ref } from 'vue';

import type { Store } from '../store/create-store.ts';
import { daemonLabels } from './daemon-labels.ts';
import Icon from './Icon.vue';
import PairDaemonDialog from './PairDaemonDialog.vue';
import UnpairConfirm from './UnpairConfirm.vue';

// The daemons this device is paired with (ADR 0037), in Settings › This device: pairing
// another, which is here as well as in the header's picker since the picker only shows once two
// are paired, and unpairing from the open one, behind a confirm. Its own component so
// ThisDeviceSection keeps its dependency budget.

const props = defineProps<{ store: Store }>();

const pairing = ref(false);
const confirming = ref(false);
const busy = ref(false);

const name = computed(() => {
  const { daemons, activeDaemon } = props.store.state;
  return activeDaemon === null ? null : (daemonLabels(daemons).get(activeDaemon) ?? null);
});

const unpair = async (): Promise<void> => {
  busy.value = true;
  await props.store.unpairDevice();
  busy.value = false;
  confirming.value = false;
};
</script>

<template>
  <div class="daemons">
    <p v-if="name !== null" class="hint">Paired with {{ name }}.</p>
    <div class="buttons">
      <button type="button" class="secondary" @click="pairing = true">
        <Icon name="plus" /> Pair another daemon
      </button>
      <button
        v-if="name !== null"
        type="button"
        class="secondary unpair"
        @click="confirming = true"
      >
        <Icon name="unpair" /> Unpair this device
      </button>
    </div>
    <PairDaemonDialog v-if="pairing" :store="store" @close="pairing = false" />
    <UnpairConfirm
      v-if="confirming && name !== null"
      :name="name"
      :busy="busy"
      @confirm="unpair"
      @cancel="confirming = false"
    />
  </div>
</template>

<style scoped>
.hint {
  color: var(--muted);
  margin: 0 0 0.5rem;
}

.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.unpair {
  color: var(--danger);
}
</style>
