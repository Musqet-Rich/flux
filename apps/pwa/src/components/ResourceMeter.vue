<script setup lang="ts">
import { useResourceMeter } from '../composables/useResourceMeter.ts';
import { meterThresholds } from '../meter/meter-thresholds.ts';
import type { Store } from '../store/create-store.ts';
import MeterPanel from './MeterPanel.vue';

// The header's resource meter (ADR 0063 § 15): runs the page's sampler for as long as the
// header is up and shows its reading against this device's marks (MeterPanel).

const props = defineProps<{ store: Store }>();

const meter = useResourceMeter(props.store);
const thresholds = meterThresholds.shared.current;
</script>

<template>
  <MeterPanel :reading="meter.reading.value" :level="meter.level.value" :thresholds="thresholds" />
</template>
