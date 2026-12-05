<script setup lang="ts">
import { computed, defineAsyncComponent, watch } from 'vue';

import type { Route, Router } from '../router/create-router.ts';
import type { Store } from '../store/create-store.ts';
import AppHeader from './AppHeader.vue';
import ArchivedSessions from './ArchivedSessions.vue';
import NewSessionView from './NewSessionView.vue';
import SessionScreens from './SessionScreens.vue';
import SettingsView from './SettingsView.vue';
import StatusBar from './StatusBar.vue';
import TreeSidebar from './TreeSidebar.vue';

// The paired app: the header (the phone's tree button and the global buttons) on top, the
// routed screen in the middle with the session tree's sidebar beside it from 48rem
// (TreeSidebar), status at the bottom.

// Loaded on demand: the runner is a rarely-opened screen, and this also keeps Shell within its
// dependency budget (a static import would make it one over).
const CommandRunner = defineAsyncComponent(() => import('./CommandRunner.vue'));

const props = defineProps<{ store: Store; router: Router }>();

const state = props.store.state;
const route = computed(() => props.router.current.route);
const active = computed(() => ('session' in route.value ? route.value.session : null));
// A session's panel route (Changes, Files, a diff, an editor), which squeezes the sidebar.
const paned = computed(() => active.value !== null && route.value.name !== 'session');
const error = computed(() => state.error?.message ?? null);
const live = computed(() => state.sessions.filter((s) => s.archived !== true));
// The status bar's context-window reading is per-session, kept with the open session's log view
// (like `thinking`), or the size the session list carries until the agent's next model call;
// off a session there is nothing to show. The level is the box's (ADR 0042 § 20), null from a
// daemon before it.
const summary = computed(() => state.sessions.find((s) => s.session === active.value));
const context = computed(() => {
  if (active.value === null) return null;
  const reading = state.logs[active.value]?.context ?? null;
  const tokens = summary.value?.contextTokens;
  return reading ?? (tokens === undefined ? null : { tokens, window: null });
});
const contextLevel = computed(() => summary.value?.contextLevel ?? null);
// The open session's Claude account and its account's usage windows (kept current live,
// store/account-usage.ts). On a session without readings from a box that sends them, none: another
// account's windows beside this one's name would mislead. Off a session, or from an older box,
// the newest windows any session reported live, as before.
const account = computed(() => summary.value?.account ?? null);
const accounted = computed(() =>
  state.sessions.some((s) => s.account !== undefined || s.usage !== undefined),
);
const rateWindows = computed(() => {
  if (summary.value === undefined || !accounted.value) return state.rateWindows;
  return summary.value.usage ?? [];
});

const go = (to: Route): void => {
  props.router.go(to);
};
const openSession = (session: string): void => {
  go({ name: 'session', session });
};
const enablePush = (): void => {
  void props.store.enablePush();
};

// Another daemon opened (the picker, an Unpair, a revocation, ADR 0037): the screen on show was
// the last one's, so its sessions list is where this one starts. Synchronous, so a notification
// that switched daemons to open a session (App.vue) routes there after this, not before. A
// switch passes through none open, so the daemon last shown is what it is compared with.
let shown = state.activeDaemon;
watch(
  () => state.activeDaemon,
  (daemon) => {
    if (daemon === null || daemon === shown) return;
    if (shown !== null) go({ name: 'sessions' });
    shown = daemon;
  },
  { flush: 'sync' },
);
</script>

<template>
  <AppHeader
    :store="store"
    :active="active"
    :screen="route.name"
    @select="openSession"
    @create="go({ name: 'new' })"
    @archived="go({ name: 'sessions' })"
    @runner="go({ name: 'runner' })"
    @settings="go({ name: 'settings' })"
  />
  <div class="frame">
    <TreeSidebar
      :store="store"
      :active="active"
      :paned="paned"
      @select="openSession"
      @create="go({ name: 'new' })"
      @archived="go({ name: 'sessions' })"
    />
    <main class="body">
      <div v-if="route.name === 'sessions'" class="list">
        <section class="empty">
          <p v-if="live.length === 0">No sessions yet.</p>
          <p v-else>Pick a session from the tree.</p>
          <button type="button" @click="go({ name: 'new' })">New session</button>
        </section>
        <ArchivedSessions :store="store" @reopened="openSession" />
      </div>
      <NewSessionView v-else-if="route.name === 'new'" :store="store" @created="openSession" />
      <SettingsView
        v-else-if="route.name === 'settings'"
        :store="store"
        @back="go({ name: 'sessions' })"
      />
      <CommandRunner
        v-else-if="route.name === 'runner'"
        :store="store"
        @back="go({ name: 'sessions' })"
      />
      <SessionScreens v-else :store="store" :route="route" @go="go" />
    </main>
  </div>
  <StatusBar
    :status="state.status"
    :daemon="state.daemon"
    :error="error"
    :push="state.push"
    :rate-windows="rateWindows"
    :account="account"
    :context="context"
    :level="contextLevel"
    @enable-push="enablePush"
    @dismiss="store.dismissError"
  />
</template>

<style scoped>
.frame {
  flex: 1;
  min-height: 0;
  display: flex;
}

.body {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

/* Scrolls as one: a long archived list would otherwise run off the bottom, out of reach. */
.list {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}

.empty {
  margin: auto;
  text-align: center;
  color: var(--muted);
}
</style>
