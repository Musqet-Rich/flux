<script setup lang="ts">
import type { Route } from '../router/create-router.ts';
import type { Store } from '../store/create-store.ts';
import ChangesView from './ChangesView.vue';
import DiffView from './DiffView.vue';
import EditView from './EditView.vue';
import FilesView from './FilesView.vue';
import PanelTabs from './PanelTabs.vue';
import PreviewView from './PreviewView.vue';
import ProcessesView from './ProcessesView.vue';
import SharedFilesView from './SharedFilesView.vue';

// The screens of a session other than the chat: changes, the file browser, a diff, the editor,
// the Preview (ADR 0044), the daemon's shared folder (ADR 0063 § 9) and the processes the agent
// started (§ 14), one at a time by the route, under the strip of tabs (PanelTabs.vue), so one
// toolbar button reaches them all. On a phone this is the whole screen and each view has its Back
// to the chat. On a wide screen (ADR 0033, `paned`) it sits in a pane beside the chat, the strip
// always there and with a close, and the Back to the chat inside a view is hidden since the chat
// is right there. Navigation goes back up as `go`; the close is its own event so the parent can
// put the focus somewhere once the button is gone.

type PanelRoute = Extract<
  Route,
  { name: 'changes' | 'files' | 'shared' | 'diff' | 'edit' | 'preview' | 'processes' }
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
</script>

<template>
  <section class="panel" :class="{ paned }">
    <PanelTabs :store="store" :route="route" :paned="paned" @go="go" @close="emit('close')" />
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
    <ProcessesView
      v-else-if="route.name === 'processes'"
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
</style>
