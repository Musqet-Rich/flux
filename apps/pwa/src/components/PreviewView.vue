<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';

import type { Store } from '../store/create-store.ts';
import Icon from './Icon.vue';
import PreviewForm from './PreviewForm.vue';
import { previewTarget } from './preview-target.ts';

// The session panel's Preview tab (ADR 0044): the URL the operator set for the session, framed,
// under a thin bar with its host, Reload, Open in new tab and Edit. Flux never reaches the page;
// the device's browser loads it from the operator's own tunnel. With no URL set the tab is the
// form that sets one. An http address, or one on the PWA's own origin, is not framed
// (preview-target.ts) and says so in one line, Open in new tab beside it. A page that refuses to
// be framed gives the browser no signal to read, so Open in new tab is always in the bar. An
// archived session's URL is shown but not changed, since the box refuses the call there; and
// until `hello` has said whether the box has Preview at all, nothing is claimed either way.

// `paned`: beside the chat on a wide screen (ADR 0033), where a Back to it has nothing to do.
const props = defineProps<{ store: Store; session: string; paned?: boolean }>();
defineEmits<{ back: [] }>();

const editing = ref(false);
const busy = ref(false);
const frame = ref<HTMLIFrameElement | null>(null);
const editButton = ref<HTMLButtonElement | null>(null);

const summary = computed(() => props.store.state.sessions.find((s) => s.session === props.session));
const target = computed(() => previewTarget.of(summary.value?.previewUrl, window.location.origin));
const archived = computed(() => summary.value?.archived === true);
// What the pane shows under the bar, in order of precedence.
const mode = computed(() => {
  const state = props.store.state;
  if (state.daemon === null) return 'connecting';
  if (!state.preview) return 'unsupported';
  const t = target.value;
  if (t === null) return archived.value ? 'archived' : 'form';
  if (editing.value) return 'form';
  return t.blocked ?? 'frame';
});
const barShown = computed(() => target.value !== null && !editing.value);
const editable = computed(() => props.store.state.preview && !archived.value);
const hostLabel = computed(() => (barShown.value ? (target.value?.host ?? '') : 'Preview'));
const frameTitle = computed(() => `Preview of ${target.value?.host ?? ''}`);
// Another device set or cleared the URL while the form was open here: its draft is stale.
watch(
  () => summary.value?.previewUrl,
  () => {
    editing.value = false;
  },
);

// Back from the form to the bar, the focus on the Edit that opened it rather than lost with
// the form.
const closeForm = async (): Promise<void> => {
  editing.value = false;
  await nextTick();
  editButton.value?.focus();
};
const set = async (value: string | null): Promise<void> => {
  busy.value = true;
  const done = await props.store.setPreview(props.session, value);
  busy.value = false;
  if (done) await closeForm();
};
const save = (value: string): void => {
  void set(value);
};
const clear = (): void => {
  void set(null);
};
const edit = (): void => {
  editing.value = true;
};
const cancel = (): void => {
  void closeForm();
};
// Re-assigning `src` loads the page again, from the address set, wherever the frame has wandered.
// A cross-origin frame offers nothing better; an address with a `#fragment` the frame is already
// on only scrolls, which is the browser's rule for a same-document navigation.
const reload = (): void => {
  if (frame.value !== null && target.value !== null) frame.value.src = target.value.url;
};
</script>

<template>
  <section class="preview">
    <div class="toolbar">
      <button
        v-if="!paned"
        type="button"
        class="secondary icon-only"
        aria-label="Back to session"
        title="Back to session"
        @click="$emit('back')"
      >
        <Icon name="back" />
      </button>
      <span class="host" :title="barShown ? target?.url : undefined">{{ hostLabel }}</span>
      <template v-if="barShown && target !== null">
        <button
          v-if="target.framable"
          type="button"
          class="secondary icon-only"
          aria-label="Reload"
          title="Reload"
          @click="reload"
        >
          <Icon name="refresh" />
        </button>
        <a
          class="open"
          :href="target.url"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Open in new tab"
          title="Open in new tab"
        >
          <Icon name="external" />
        </a>
        <button
          v-if="editable"
          ref="editButton"
          type="button"
          class="secondary icon-only"
          aria-label="Edit preview URL"
          title="Edit preview URL"
          @click="edit"
        >
          <Icon name="edit" />
        </button>
      </template>
    </div>
    <p v-if="mode === 'connecting'" class="empty">Connecting to the box…</p>
    <p v-else-if="mode === 'unsupported'" class="empty">
      This box's daemon has no Preview yet; update it to set one.
    </p>
    <p v-else-if="mode === 'archived'" class="empty">
      This session is archived; reopen it to set a Preview.
    </p>
    <PreviewForm
      v-else-if="mode === 'form'"
      :url="target?.url ?? null"
      :busy="busy"
      @save="save"
      @clear="clear"
      @cancel="cancel"
    />
    <p v-else-if="mode === 'http'" class="notice">
      The browser will not show an http page inside Flux, which is https: open it in a new tab, or
      serve it over https (Tailscale Serve does).
    </p>
    <p v-else-if="mode === 'same-origin'" class="notice">
      This address is Flux's own, so it is not shown here: open it in a new tab.
    </p>
    <iframe
      v-else
      ref="frame"
      class="frame"
      :src="target?.url"
      :title="frameTitle"
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
      referrerpolicy="no-referrer"
    />
  </section>
</template>

<style scoped>
.preview {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.toolbar {
  flex: none;
  display: flex;
  gap: 0.5rem;
  align-items: center;
  padding: 0.4rem 0.75rem;
  border-bottom: 1px solid var(--border);
}

.host {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--muted);
}

/* A link that looks like the icon-only buttons beside it (base.css `button.icon-only`). */
.open {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0.45rem 0.6rem;
  font-size: 1.05rem;
  line-height: 1;
  color: var(--fg);
  background: var(--panel-2);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}

.empty,
.notice {
  color: var(--muted);
  text-align: center;
  margin: 2rem 1rem;
}

.frame {
  flex: 1;
  min-height: 0;
  width: 100%;
  border: 0;
  background: var(--panel);
}
</style>
