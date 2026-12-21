<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';

import { useWhenConnected } from '../composables/useWhenConnected.ts';
import type { Store } from '../store/create-store.ts';
import Icon from './Icon.vue';
import SpendAccountRow from './SpendAccountRow.vue';
import { spendRows } from './spend-rows.ts';
import SpendSessionRow from './SpendSessionRow.vue';

// The Spend page (ADR 0063 § 11): each account's usage on top, then every session's tokens
// grouped under the Director, each Lead (a group folds) and Unmanaged. It only shows: the one
// thing it writes is an account's stop line, a marker on this page.
//
// It reads `spend.read` on open, once the box is reachable and after each reconnect, on the
// refresh button, and whenever a live `rate_limit` event arrives (the store replaces
// `state.rateWindows` with each one), since that is when an account's use moves. A daemon
// without the method leaves `state.spend` at `none` and this says so; the header hides its button.

const props = defineProps<{ store: Store }>();
defineEmits<{ back: [] }>();

const state = props.store.state;
const refresh = (): void => {
  void props.store.refreshSpend();
};
useWhenConnected(() => state.status, refresh);
watch(() => state.rateWindows, refresh);

// A clock ticked once a minute, so resets count down and a passed one dims without a reload.
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | null = null;
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now();
  }, 60_000);
});
onUnmounted(() => {
  if (timer !== null) clearInterval(timer);
});

const titleOf = (session: string): string =>
  state.sessions.find((s) => s.session === session)?.title ?? session;
const view = computed(() => {
  const spend = state.spend;
  if (spend === null || spend === 'none') return null;
  return spendRows.spendView(spend, titleOf, now.value);
});
const empty = computed(
  () => view.value !== null && view.value.groups.length === 0 && view.value.unmanaged.length === 0,
);

const setStopLine = (key: string, stopLine: number | null): void => {
  void props.store.setStopLine(key, stopLine);
};
</script>

<template>
  <section class="spend">
    <div class="toolbar">
      <button
        type="button"
        class="secondary icon-only"
        aria-label="Back to sessions"
        title="Back to sessions"
        @click="$emit('back')"
      >
        <Icon name="back" />
      </button>
      <h1>Spend</h1>
      <button
        v-if="state.spend !== 'none'"
        type="button"
        class="secondary icon-only reload"
        aria-label="Refresh spend"
        title="Refresh"
        @click="refresh"
      >
        <Icon name="refresh" />
      </button>
    </div>
    <div class="body">
      <p v-if="state.spend === 'none'" class="hint">
        This daemon does not report spend. Update it to see this page.
      </p>
      <p v-else-if="view === null" class="hint">Loading…</p>
      <template v-else>
        <section class="accounts" aria-label="Accounts">
          <p v-if="view.accounts.length === 0" class="hint">No account readings yet.</p>
          <SpendAccountRow
            v-for="a in view.accounts"
            :key="a.key"
            :account="a"
            @stop-line="setStopLine"
          />
        </section>
        <section class="sessions" aria-label="Sessions">
          <h2>Tokens</h2>
          <p v-if="empty" class="hint">No session has used tokens this week.</p>
          <details v-for="g in view.groups" :key="g.id" class="group" :class="g.role" open>
            <summary>
              <span class="head">
                <span class="role">{{ g.role === 'director' ? 'Director' : 'Lead' }}</span>
                {{ g.head.title }}
              </span>
              <span class="totals">today {{ g.today }} · 7d {{ g.week }}</span>
            </summary>
            <SpendSessionRow :row="g.head" :label="`${g.head.title} (own)`" />
            <SpendSessionRow v-for="s in g.sessions" :key="s.session" :row="s" />
          </details>
          <div v-if="view.unmanaged.length > 0" class="group unmanaged">
            <h3>Unmanaged</h3>
            <SpendSessionRow v-for="s in view.unmanaged" :key="s.session" :row="s" />
          </div>
        </section>
      </template>
    </div>
  </section>
</template>

<style scoped>
.spend {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.toolbar {
  flex: none;
  display: flex;
  gap: 0.75rem;
  align-items: center;
  padding: 0.4rem 0.75rem;
  border-bottom: 1px solid var(--border);
}

h1 {
  font-size: 1.1rem;
  margin: 0;
}

.reload {
  margin-left: auto;
}

.body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.hint {
  color: var(--muted);
  margin: 0;
}

.accounts {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 20rem), 1fr));
  gap: 0.75rem;
}

.sessions {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-width: 0;
}

h2,
h3 {
  font-size: 1rem;
  margin: 0;
}

.group {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 0.4rem 0.75rem;
  min-width: 0;
}

/* The default marker shows it folds; the totals wrap under the title on a narrow screen. */
summary {
  cursor: pointer;
  padding: 0.2rem 0;
  overflow-wrap: anywhere;
}

.head {
  font-weight: 600;
  margin-right: 0.6rem;
}

.role {
  color: var(--muted);
  font-size: 0.8rem;
  font-weight: normal;
  margin-right: 0.3rem;
}

.totals {
  display: inline-block;
  font-variant-numeric: tabular-nums;
  font-size: 0.85rem;
}
</style>
