<script setup lang="ts">
import { semver } from '@flux/protocol';
import { computed, ref } from 'vue';

import type { SyncStorage } from '../browser-storage.ts';
import { browserStorage } from '../browser-storage.ts';
import type { Store } from '../store/create-store.ts';
import { version } from '../version.ts';

// The banner for an app older than the daemon it talks to (ADR 0021 § 7): the box answered
// `hello` with a newer version than this build, so this tab predates the relay's current app
// and lacks whatever the box's release added (a drain shown in Settings, presence, …). Reload
// fetches the relay's current build; the service worker caches nothing. A daemon older than the
// app is the usual spread (§ 5) and a reload cannot change it, so it gets no banner. The relay
// may not be redeployed onto the box's release yet, so the text promises no version. Not now is
// kept in `localStorage`, across reloads and launches, for that daemon version and older ones
// (several daemons may differ, ADR 0037), until a newer one answers; a stored value that is not
// a version counts as none. `app`, `reload` and `storage` are for tests; they default to this
// build, the page and the browser.

const props = withDefaults(
  defineProps<{ store: Store; app?: string; reload?: () => void; storage?: SyncStorage }>(),
  { app: version, reload: () => globalThis.location.reload(), storage: () => browserStorage },
);

const storageKey = 'flux.staleAppDismissed';
const stored = props.storage.getItem(storageKey);
const dismissed = ref(stored !== null && semver.isValid(stored) ? stored : null);

const daemon = computed(() => props.store.state.daemonVersion);
const stale = computed(
  () =>
    daemon.value !== null &&
    semver.isNewer(daemon.value, props.app) &&
    (dismissed.value === null || semver.isNewer(daemon.value, dismissed.value)),
);

const dismiss = (): void => {
  // Not now shows only while `stale`, so the daemon's version is there and newer than any kept.
  if (daemon.value === null) return;
  dismissed.value = daemon.value;
  props.storage.setItem(storageKey, daemon.value);
};
</script>

<template>
  <section v-if="stale" class="stale" aria-label="App update">
    <p class="what" role="status">Flux has updated. Reload to get the latest app.</p>
    <div class="actions">
      <button type="button" @click="reload">Reload</button>
      <button type="button" class="secondary" @click="dismiss">Not now</button>
    </div>
  </section>
</template>

<style scoped>
.stale {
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
