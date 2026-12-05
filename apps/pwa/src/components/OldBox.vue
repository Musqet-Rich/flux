<script setup lang="ts">
import { semver } from '@flux/protocol';
import { computed, ref } from 'vue';

import type { SyncStorage } from '../browser-storage.ts';
import { browserStorage } from '../browser-storage.ts';
import type { Store } from '../store/create-store.ts';
import { version } from '../version.ts';

// The banner for a daemon older than the app (ADR 0021 § 7, the reverse of StaleApp.vue): the
// box answered `hello` with an older version than this build, so the app may offer what the box
// cannot do yet. A released daemon (1.0.0 on) updates itself from Settings (ADR 0021 § 6, the
// `daemon.update` RPC), so the banner points there and its Update opens Settings, where the box
// checks for and verifies the release first; one below 1.0.0 (a source-run `0.0.0-dev`) cannot,
// so it says to update it from the box, with no Update. It names no version. Not now is kept in `localStorage`, across reloads and launches, for that daemon
// version and older ones (several daemons may differ, ADR 0037), so the same box does not ask
// again until it runs a newer version that is still older than the app; a stored value that is
// not a version counts as none. A missing or malformed version shows nothing. `app` and
// `storage` are for tests; they default to this build and the browser.

const props = withDefaults(defineProps<{ store: Store; app?: string; storage?: SyncStorage }>(), {
  app: version,
  storage: () => browserStorage,
});

const storageKey = 'flux.oldBoxDismissed';
const stored = props.storage.getItem(storageKey);
const dismissed = ref(stored !== null && semver.isValid(stored) ? stored : null);

const daemon = computed(() => props.store.state.daemonVersion);
const old = computed(
  () =>
    daemon.value !== null &&
    semver.isNewer(props.app, daemon.value) &&
    (dismissed.value === null || semver.isNewer(daemon.value, dismissed.value)),
);

// The first release with `daemon.update` (ADR 0022).
const selfUpdating = '1.0.0';
const updatable = computed(
  () => daemon.value !== null && !semver.isNewer(selfUpdating, daemon.value),
);

const emit = defineEmits<{ update: [] }>();

const dismiss = (): void => {
  // Not now shows only while `old`, so the daemon's version is there.
  if (daemon.value === null) return;
  dismissed.value = daemon.value;
  props.storage.setItem(storageKey, daemon.value);
};
</script>

<template>
  <section v-if="old" class="old" aria-label="Box update">
    <p class="what" role="status">
      This box runs an older Flux. Update it {{ updatable ? 'in Settings' : 'from the box' }}.
    </p>
    <div class="actions">
      <button v-if="updatable" type="button" class="update" @click="emit('update')">Update</button>
      <button type="button" class="secondary" @click="dismiss">Not now</button>
    </div>
  </section>
</template>

<style scoped>
.old {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem 0.8rem;
  padding: 0.6rem 0.9rem;
  background: var(--panel-2);
  border-bottom: 1px solid var(--border);
}

.what {
  margin: 0;
}

.actions {
  display: flex;
  gap: 0.5rem;
}
</style>
