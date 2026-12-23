<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue';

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

// Loaded on demand: the runner, the Spend page and the Help page are rarely-opened screens, and
// this also keeps Shell within its dependency budget (a static import would make it one over).
const CommandRunner = defineAsyncComponent(() => import('./CommandRunner.vue'));
const SpendView = defineAsyncComponent(() => import('./SpendView.vue'));
const HelpView = defineAsyncComponent(() => import('./HelpView.vue'));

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
// account's windows beside this one's name would mislead. Off a session, the windows of the account
// the box is on. From an older box, the newest windows any session reported live, as before.
const account = computed(() => summary.value?.account ?? null);
const accounted = computed(() =>
  state.sessions.some((s) => s.account !== undefined || s.usage !== undefined),
);
// The box has one login and moves its live sessions with it, so the account they agree on is the
// box's. While they differ (one just reopened keeps the account it ran on until it starts), or
// with no named account, there is none to show.
const boxUsage = computed(() => {
  const on = live.value.filter((s) => s.account !== undefined);
  const accounts = new Set(on.map(({ account: a }) => JSON.stringify([a?.kind, a?.email, a?.org])));
  const [first] = on;
  return accounts.size === 1 && first?.account?.email !== undefined ? first.usage : undefined;
});
const rateWindows = computed(() => {
  if (!accounted.value) return state.rateWindows;
  return (summary.value === undefined ? boxUsage.value : summary.value.usage) ?? [];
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
    @spend="go({ name: 'spend' })"
    @help="go({ name: 'help' })"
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
      <SpendView
        v-else-if="route.name === 'spend'"
        :store="store"
        @back="go({ name: 'sessions' })"
      />
      <HelpView
        v-else-if="route.name === 'help'"
        :store="store"
        @back="go({ name: 'sessions' })"
        @created="openSession($event.session)"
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
