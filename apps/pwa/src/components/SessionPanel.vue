<script setup lang="ts">
import { computed } from 'vue';

import type { Route } from '../router/create-router.ts';
import type { Store } from '../store/create-store.ts';
import ChangesView from './ChangesView.vue';
import DiffView from './DiffView.vue';
import EditView from './EditView.vue';
import FilesView from './FilesView.vue';
import Icon from './Icon.vue';
import PreviewView from './PreviewView.vue';
import SharedFilesView from './SharedFilesView.vue';

// The screens of a session other than the chat: changes, the file browser, a diff, the editor,
// the Preview (ADR 0044) and the daemon's shared folder (ADR 0063 § 9), one at a time by the
// route, under a strip of tabs, Changes, Files, Shared (once the box has named the folder's root)
// and, from a daemon that has it (`hello.preview`), Preview, so one toolbar button reaches them
// all. On a phone this is the whole screen and each view has its Back to the chat; the strip
// shows over Changes, Files, Shared and Preview only, since a diff and the editor have their own Back to
// where they were opened from. On a wide screen (ADR 0033, `paned`) it sits in a
// pane beside the chat, the strip always there and with a close, and the Back to the chat
// inside a view is hidden since the chat is right there. The tabs are navigation, not an ARIA
// tablist: each is a route, the lit one `aria-current`. A diff belongs to Changes and the
// editor to wherever it was opened from, so the parent is the lit one. Navigation goes back up
// as `go`; the close is its own event so the parent can put the focus somewhere once the
// button is gone.

type PanelRoute = Extract<
  Route,
  { name: 'changes' | 'files' | 'shared' | 'diff' | 'edit' | 'preview' }
>;

const props = defineProps<{ store: Store; route: PanelRoute; paned: boolean }>();
const emit = defineEmits<{ go: [to: Route]; close: [] }>();

const go = (to: Route): void => {
  emit('go', to);
};
const openSession = (): void => {
  go({ name: 'session', session: props.route.session });
};
const openChanges = (): void => {
  go({ name: 'changes', session: props.route.session });
};
const openDiff = (path: string, from: string | null): void => {
  const { session } = props.route;
  go(from === null ? { name: 'diff', session, path } : { name: 'diff', session, path, from });
};
const openEdit = (path: string): void => {
  go({ name: 'edit', session: props.route.session, path });
};
const openFiles = (): void => {
  go({ name: 'files', session: props.route.session, path: '' });
};
const openPreview = (): void => {
  go({ name: 'preview', session: props.route.session });
};
const openShared = (path = ''): void => {
  go({ name: 'shared', session: props.route.session, path });
};
// A file opens in its own folder, so the crumbs and back lead there even from Recent.
const openSharedFile = (file: string): void => {
  const cut = file.lastIndexOf('/');
  go({
    name: 'shared',
    session: props.route.session,
    path: cut === -1 ? '' : file.slice(0, cut),
    file,
  });
};
const enterDir = (path: string): void => {
  go({ name: 'files', session: props.route.session, path });
};
// A file opened from the browser carries its containing dir, so the editor's back returns there.
const editFromFiles = (path: string): void => {
  const { session } = props.route;
  go({ name: 'edit', session, path, dir: props.route.name === 'files' ? props.route.path : '' });
};
const backFromEdit = (): void => {
  const r = props.route;
  if (r.name === 'edit' && r.dir !== undefined)
    go({ name: 'files', session: r.session, path: r.dir });
  else openChanges();
};
// Shown once the box has named the folder's root: never for a daemon without it.
const sharedShown = computed(() => props.store.state.sharedRoot !== null);
const tabbed = computed(
  () => props.paned || ['changes', 'files', 'shared', 'preview'].includes(props.route.name),
);
const tab = computed((): 'changes' | 'files' | 'shared' | 'preview' => {
  const r = props.route;
  if (r.name === 'preview') return 'preview';
  if (r.name === 'shared') return 'shared';
  if (r.name === 'files' || (r.name === 'edit' && r.dir !== undefined)) return 'files';
  return 'changes';
});
</script>

<template>
  <section class="panel" :class="{ paned }">
    <nav v-if="tabbed" class="tabs" aria-label="Session panel">
      <button
        type="button"
        class="tab"
        :aria-current="tab === 'changes' ? 'page' : undefined"
        @click="openChanges"
      >
        Changes
      </button>
      <button
        type="button"
        class="tab"
        :aria-current="tab === 'files' ? 'page' : undefined"
        @click="openFiles"
      >
        Files
      </button>
      <button
        v-if="sharedShown"
        type="button"
        class="tab"
        :aria-current="tab === 'shared' ? 'page' : undefined"
        @click="openShared()"
      >
        Shared
      </button>
      <button
        v-if="store.state.preview"
        type="button"
        class="tab"
        :aria-current="tab === 'preview' ? 'page' : undefined"
        @click="openPreview"
      >
        Preview
      </button>
      <button
        v-if="paned"
        type="button"
        class="secondary icon-only close"
        aria-label="Close pane"
        title="Close pane"
        @click="emit('close')"
      >
        <Icon name="close" />
      </button>
    </nav>
    <ChangesView
      v-if="route.name === 'changes'"
      :store="store"
      :session="route.session"
      :paned="paned"
      @open="openDiff"
      @edit="openEdit"
      @back="openSession"
    />
    <FilesView
      v-else-if="route.name === 'files'"
      :store="store"
      :session="route.session"
      :path="route.path"
      :paned="paned"
      @enter="enterDir"
      @open="editFromFiles"
      @back="openSession"
    />
    <SharedFilesView
      v-else-if="route.name === 'shared'"
      :store="store"
      :path="route.path"
      :file="route.file ?? null"
      :paned="paned"
      @enter="openShared"
      @open="openSharedFile"
      @back="openSession"
    />
    <PreviewView
      v-else-if="route.name === 'preview'"
      :store="store"
      :session="route.session"
      :paned="paned"
      @back="openSession"
    />
    <EditView
      v-else-if="route.name === 'edit'"
      :store="store"
      :session="route.session"
      :path="route.path"
      :dir="route.dir ?? null"
      @back="backFromEdit"
    />
    <DiffView
      v-else
      :store="store"
      :session="route.session"
      :path="route.path"
      :from="route.from ?? null"
      @edit="openEdit(route.path)"
      @back="openChanges"
    />
  </section>
</template>

<style scoped>
.panel {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.tabs {
  flex: none;
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.3rem 0.5rem;
  border-bottom: 1px solid var(--border);
  background: var(--panel);
}

/* A tab is text with a line under the lit one, like the session tabs above. */
.tab {
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  padding: 0.3rem 0.6rem;
  color: var(--muted);
  font: inherit;
  cursor: pointer;
}

.tab[aria-current='page'] {
  color: var(--fg);
  border-bottom-color: var(--accent);
}

.close {
  margin-left: auto;
}
</style>
