<script setup lang="ts">
import { computed, ref } from 'vue';

import { useDismiss } from '../composables/useDismiss.ts';
import type { Store } from '../store/create-store.ts';
import type { DeleteOptions, Spec } from '../store/session-actions.ts';
import DeleteConfirm from './DeleteConfirm.vue';
import Icon from './Icon.vue';
import RenameForm from './RenameForm.vue';
import SpecForm from './SpecForm.vue';

// The session's own menu, in its toolbar: rename, set the model and effort (which restarts the
// agent, ADR 0032), clear the agent's context, turn the session meter on or off, archive, or
// delete. No menu library: a button
// with `aria-haspopup="menu"` and a `role="menu"` list it shows, closed by Escape or a tap
// elsewhere. Archiving and deleting leave the session, so the parent is told to navigate away.

const props = defineProps<{ store: Store; session: string }>();
const emit = defineEmits<{ closed: [] }>();

const root = ref<HTMLElement | null>(null);
const trigger = ref<HTMLElement | null>(null);
const open = ref(false);
// Escape gives the focus back to the menu button (useDismiss).
useDismiss(open, root, trigger);
const confirming = ref(false);
const renaming = ref(false);
const respeccing = ref(false);
const dirty = ref<string | null>(null);
const busy = ref(false);

const summary = computed(() => props.store.state.sessions.find((s) => s.session === props.session));
const title = computed(() => summary.value?.title ?? '');
const meterOn = computed(() => summary.value?.meter === true);

const toggle = (): void => {
  open.value = !open.value;
};

const run = async (action: () => Promise<boolean>, leave: boolean): Promise<void> => {
  open.value = false;
  busy.value = true;
  const ok = await action();
  busy.value = false;
  if (ok && leave) emit('closed');
};

const startRename = (): void => {
  open.value = false;
  confirming.value = false;
  respeccing.value = false;
  renaming.value = true;
};
const startRespec = (): void => {
  open.value = false;
  confirming.value = false;
  renaming.value = false;
  respeccing.value = true;
};
const cancelRespec = (): void => {
  respeccing.value = false;
};
const respec = async (spec: Spec): Promise<void> => {
  busy.value = true;
  const ok = await props.store.restartSession(props.session, spec);
  busy.value = false;
  if (ok) respeccing.value = false;
};
const cancelRename = (): void => {
  renaming.value = false;
};
const rename = async (next: string): Promise<void> => {
  busy.value = true;
  const ok = await props.store.renameSession(props.session, next);
  busy.value = false;
  if (ok) renaming.value = false;
};
const clear = (): void => {
  void run(() => props.store.clearSession(props.session), false);
};
const toggleMeter = (): void => {
  const on = !meterOn.value;
  void run(() => props.store.setMeter(props.session, on), false);
};
const archive = (): void => {
  void run(() => props.store.archiveSession(props.session), true);
};
const startDelete = (): void => {
  open.value = false;
  renaming.value = false;
  respeccing.value = false;
  dirty.value = null;
  confirming.value = true;
};
const cancel = (): void => {
  confirming.value = false;
  dirty.value = null;
};
const remove = async (options: DeleteOptions): Promise<void> => {
  busy.value = true;
  const outcome = await props.store.deleteSession(props.session, options);
  busy.value = false;
  if (outcome.ok) {
    confirming.value = false;
    emit('closed');
  } else if (outcome.dirty === null) {
    cancel();
  } else {
    dirty.value = outcome.dirty;
  }
};
</script>

<template>
  <div ref="root" class="menu-root">
    <button
      ref="trigger"
      type="button"
      class="secondary icon-only"
      aria-haspopup="menu"
      :aria-expanded="open"
      aria-label="Session menu"
      title="Session menu"
      :disabled="busy"
      @click="toggle"
    >
      <Icon name="menu" />
    </button>
    <div v-if="open" class="menu" role="menu" aria-label="Session">
      <button type="button" role="menuitem" @click="startRename">
        <Icon name="edit" />Rename…
      </button>
      <button type="button" role="menuitem" @click="startRespec">
        <Icon name="settings" />Model &amp; effort…
      </button>
      <button type="button" role="menuitem" @click="clear">
        <Icon name="clear" />Clear context
      </button>
      <button
        type="button"
        role="menuitemcheckbox"
        :aria-checked="meterOn"
        title="Each message the agent gets ends with a line on its context size, time and tokens"
        @click="toggleMeter"
      >
        <Icon name="compact" />Session meter: {{ meterOn ? 'on' : 'off' }}
      </button>
      <button type="button" role="menuitem" @click="archive"><Icon name="archive" />Archive</button>
      <button type="button" role="menuitem" class="danger" @click="startDelete">
        <Icon name="trash" />Delete…
      </button>
    </div>
    <div v-if="renaming" class="sheet">
      <RenameForm :title="title" :busy="busy" @confirm="rename" @cancel="cancelRename" />
    </div>
    <div v-if="respeccing" class="sheet">
      <SpecForm
        :model="summary?.model"
        :effort="summary?.effort"
        :busy="busy"
        @confirm="respec"
        @cancel="cancelRespec"
      />
    </div>
    <div v-if="confirming" class="sheet">
      <DeleteConfirm :dirty="dirty" :busy="busy" @confirm="remove" @cancel="cancel" />
    </div>
  </div>
</template>

<style scoped>
.menu-root {
  position: relative;
  flex: none;
}

.menu {
  position: absolute;
  right: 0;
  top: calc(100% + 0.25rem);
  z-index: 2;
  min-width: 10rem;
  display: flex;
  flex-direction: column;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: 0 4px 16px rgb(0 0 0 / 40%);
  overflow: hidden;
}

.menu button {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: transparent;
  color: var(--fg);
  border-radius: 0;
  text-align: left;
  padding: 0.6rem 0.9rem;
}

.menu button:hover {
  background: var(--panel-2);
}

.menu .danger {
  color: var(--danger);
}

.sheet {
  position: absolute;
  right: 0;
  top: calc(100% + 0.25rem);
  z-index: 2;
  width: min(20rem, 90vw);
}
</style>
