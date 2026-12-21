<script setup lang="ts">
import type { SessionView } from './spend-rows.ts';

// One session's tokens on the Spend page: today and over the seven days, with the week's split
// into input, output and cache under it (cache reads usually lead). An archived or deleted
// session is still listed for what it spent this week, flagged.

defineProps<{ row: SessionView; label?: string }>();
</script>

<template>
  <div class="spend-session" :class="{ gone: row.deleted }">
    <div class="line">
      <span class="title">{{ label ?? row.title }}</span>
      <span v-if="row.archived" class="flag">archived</span>
      <span v-if="row.deleted" class="flag">deleted</span>
      <span class="counts">
        <span class="today">today {{ row.today }}</span>
        <span class="week">7d {{ row.week }}</span>
      </span>
    </div>
    <div class="breakdown">{{ row.breakdown }}</div>
  </div>
</template>

<style scoped>
.spend-session {
  padding: 0.35rem 0;
  min-width: 0;
}

.line {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.5rem;
  align-items: baseline;
}

.title {
  flex: 1 1 8rem;
  min-width: 0;
  overflow-wrap: anywhere;
}

.gone .title {
  color: var(--muted);
}

.flag {
  font-size: 0.75rem;
  color: var(--muted);
  border: 1px solid var(--border);
  border-radius: 0.6rem;
  padding: 0 0.4rem;
}

.counts {
  display: flex;
  gap: 0.6rem;
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}

.week {
  font-weight: 600;
}

.breakdown {
  color: var(--muted);
  font-size: 0.8rem;
  overflow-wrap: anywhere;
}
</style>
