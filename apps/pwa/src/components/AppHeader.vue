<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import { usePhone } from '../composables/usePhone.ts';
import type { Store } from '../store/create-store.ts';
import HelpModal from './HelpModal.vue';
import Icon from './Icon.vue';
import OldBox from './OldBox.vue';
import ResourceMeter from './ResourceMeter.vue';
import StaleApp from './StaleApp.vue';
import TreeDrawer from './TreeDrawer.vue';
import UnknownDevice from './UnknownDevice.vue';

// The bar above every screen: on a phone (ADR 0042 § 17) the tree button and the open
// session's title (TreeDrawer), the daemon picker living in the tree's header; on a wider
// screen nothing at its start, the tree being the sidebar's (TreeSidebar, which Shell places).
// Then the resource meter (ADR 0063 § 15), the command runner, Spend (ADR 0063 § 11), help and
// settings buttons;
// under it, the banners for an open daemon that no longer knows this device, for an app older than the daemon and for a daemon older
// than the app (whose Update opens settings). It owns the help
// modal its button opens, a created help session coming out as a `select`. Its own component
// so Shell keeps its dependency budget; `screen` is the route name, so the runner, Spend and
// settings buttons can show which of them is open.

const props = defineProps<{
  store: Store;
  active: string | null;
  screen: string;
}>();
const emit = defineEmits<{
  select: [session: string];
  create: [];
  archived: [];
  runner: [];
  settings: [];
  spend: [];
}>();

// The Spend button hides only for a daemon that answered `not_found` to `spend.read`, which is
// asked on each connect (useWhenConnected written out, since the file is at its import budget).
// Until it answers the button shows, so a read that timed out or failed hides nothing; an older
// daemon shows it for that moment.
watch(
  () => props.store.state.status,
  (now, before) => {
    if (now === 'connected' && before !== 'connected') void props.store.refreshSpend();
  },
  { immediate: true },
);
const spendable = computed(() => props.store.state.spend !== 'none');

const phone = usePhone();
const helpOpen = ref(false);
const onHelpCreated = (session: { session: string }): void => {
  helpOpen.value = false;
  emit('select', session.session);
};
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
    <ResourceMeter class="lead" :store="store" />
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
      v-if="spendable"
      type="button"
      class="gear icon-only"
      :class="{ active: screen === 'spend' }"
      aria-label="Spend"
      title="Spend"
      @click="$emit('spend')"
    >
      <Icon name="spend" />
    </button>
    <button
      type="button"
      class="gear icon-only"
      aria-label="Ask about Flux"
      title="Ask about Flux"
      @click="helpOpen = true"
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
  <HelpModal v-if="helpOpen" :store="store" @created="onHelpCreated" @close="helpOpen = false" />
  <UnknownDevice :store="store" />
  <StaleApp :store="store" />
  <OldBox :store="store" @update="$emit('settings')" />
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

/* The buttons keep to the end: on a phone TreeDrawer takes the room before them. */
.lead {
  margin-left: auto;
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
