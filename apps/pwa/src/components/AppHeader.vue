<script setup lang="ts">
import type { SessionSummary } from '@flux/protocol';

import { usePhone } from '../composables/usePhone.ts';
import type { Store } from '../store/create-store.ts';
import type { SwitchKey } from '../store/store-state.ts';
import DaemonPicker from './DaemonPicker.vue';
import Icon from './Icon.vue';
import SessionTabs from './SessionTabs.vue';
import TreeDrawer from './TreeDrawer.vue';
import UnknownDevice from './UnknownDevice.vue';

// The bar above every screen: the daemon picker once two daemons are paired (ADR 0037), the
// session tabs, then the command runner, help and settings buttons; under it, the banner for an
// open daemon that no longer knows this device. On a phone (ADR 0042 § 17) the picker and tabs
// give way to the tree button and the open session's title (TreeDrawer.vue), the picker moving
// into the tree's header; the tabs are only hidden, so the switch chord still walks them. Its own component so Shell keeps its dependency
// budget; `screen` is the route name, so the runner and settings buttons can show which of them
// is open.

defineProps<{
  store: Store;
  sessions: SessionSummary[];
  active: string | null;
  chord: SwitchKey;
  screen: string;
}>();
defineEmits<{
  select: [session: string];
  create: [];
  archived: [];
  runner: [];
  help: [];
  settings: [];
}>();

const phone = usePhone();
</script>

<template>
  <header class="top">
    <TreeDrawer
      v-show="phone"
      :store="store"
      :active="active"
      :screen="screen"
      :phone="phone"
      @select="$emit('select', $event)"
      @create="$emit('create')"
      @archived="$emit('archived')"
    />
    <DaemonPicker v-if="!phone" :store="store" />
    <SessionTabs
      v-show="!phone"
      :sessions="sessions"
      :active="active"
      :chord="chord"
      @select="$emit('select', $event)"
      @create="$emit('create')"
    />
    <button
      type="button"
      class="gear icon-only"
      :class="{ active: screen === 'runner' }"
      aria-label="Command runner"
      title="Run a command"
      @click="$emit('runner')"
    >
      <Icon name="runner" />
    </button>
    <button
      type="button"
      class="gear icon-only"
      aria-label="Ask about Flux"
      title="Ask about Flux"
      @click="$emit('help')"
    >
      <Icon name="help" />
    </button>
    <button
      type="button"
      class="gear icon-only"
      :class="{ active: screen === 'settings' }"
      aria-label="Settings"
      title="Settings"
      @click="$emit('settings')"
    >
      <Icon name="settings" />
    </button>
  </header>
  <UnknownDevice :store="store" />
</template>

<style scoped>
.top {
  flex: none;
  display: flex;
  align-items: center;
  border-bottom: 1px solid var(--border);
  background: var(--panel);
  padding-top: env(safe-area-inset-top);
}

/* SessionTabs' root, `nav.tabs`, takes the room the buttons leave. */
.tabs {
  flex: 1;
  min-width: 0;
}

.gear {
  flex: none;
  background: transparent;
  color: var(--muted);
  font-size: 1.2rem;
  line-height: 1;
  padding: 0.4rem 0.5rem;
  margin-right: 0.3rem;
}

.gear.active {
  color: var(--fg);
}
</style>
