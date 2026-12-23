<script setup lang="ts">
import type { SharedContent, SharedEntry, SharedFile } from '@flux/protocol';
import type { VNode } from 'vue';
import { computed, ref, watch } from 'vue';

import { ClientError } from '../client/client-error.ts';
import { sharedLinks } from '../markdown/shared-links.ts';
import type { Store } from '../store/create-store.ts';
import { formatBytes } from './format-bytes.ts';
import Icon from './Icon.vue';
import { saveBlob } from './save-blob.ts';
import SharedFolderList from './SharedFolderList.vue';
import SharedToolbar from './SharedToolbar.vue';

// The daemon's shared folder (ADR 0063 § 9), where sessions leave deliverables: read-only. At
// the root, Recent comes first (the newest files anywhere, each with the session that wrote it
// and when), then the folder itself; below the root, the folder alone. A Markdown file opens
// here rendered through the timeline's renderer; tapping any other file downloads it, a slice at
// a time (store.fetchShared). The folder shown (`path`) and the file open (`file`) live in the
// URL, so Back and reload are stateless; a path in the chat links straight to one.
//
// A file opened that is not Markdown (only a link in the chat can open one) shows its size
// with a Download button, since a download wants the operator's tap.

// `paned`: beside the chat on a wide screen (ADR 0033), where the root's Back to it has nothing
// to do.
const props = defineProps<{ store: Store; path: string; file: string | null; paned?: boolean }>();
const emit = defineEmits<{ enter: [path: string]; open: [file: string]; back: [] }>();

const entries = ref<SharedEntry[] | null>(null);
const recent = ref<SharedFile[] | null>(null);
const content = ref<SharedContent | null>(null);
const single = ref<SharedEntry | null>(null);
const loading = ref(false);
const failure = ref<string | null>(null);
const fetching = ref<{ name: string; progress: number } | null>(null);
const fetchError = ref<string | null>(null);
// A file that turns out to be a folder (a link written without its trailing `/`) is shown as
// that folder in place: a redirect would add a history entry for Back to bounce on.
const asFolder = ref<string | null>(null);
const shownPath = computed(() => asFolder.value ?? props.path);
const shownFile = computed(() => (asFolder.value === null ? props.file : null));
const where = (): string => `${shownPath.value}\n${shownFile.value ?? ''}`;

// The view is reused across `path` and `file` changes, so loads can overlap; only the latest
// one's answer is painted.
let token = 0;

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
const isMarkdown = (path: string): boolean => /\.(?:md|markdown)$/iu.test(path);

const listFolder = async (path: string, mine: number): Promise<void> => {
  const [listed, newest] = await Promise.all([
    props.store.listShared(path),
    path === '' ? props.store.recentShared() : Promise.resolve(null),
  ]);
  if (mine !== token) return;
  entries.value = listed;
  recent.value = newest;
};

const load = async (): Promise<void> => {
  const mine = ++token;
  loading.value = true;
  failure.value = null;
  const file = shownFile.value;
  try {
    if (file !== null && isMarkdown(file)) {
      const read = await props.store.readShared(file);
      if (mine !== token) return;
      content.value = read;
      return;
    }
    if (file !== null) {
      // Not Markdown: its folder's listing gives its size without fetching the file.
      const cut = file.lastIndexOf('/');
      const listed = await props.store.listShared(cut === -1 ? '' : file.slice(0, cut));
      if (mine !== token) return;
      const name = baseName(file);
      const found = listed.find((e) => e.name === name);
      if (found?.kind === 'dir') {
        asFolder.value = file;
        await listFolder(file, mine);
        return;
      }
      if (found === undefined)
        throw new ClientError('not_found', `${name} is not in the shared folder`);
      single.value = found;
      return;
    }
    await listFolder(shownPath.value, mine);
  } catch (error) {
    if (mine !== token) return;
    entries.value = null;
    recent.value = null;
    content.value = null;
    single.value = null;
    failure.value = reason(error);
  } finally {
    if (mine === token) loading.value = false;
  }
};

watch(
  () => [props.path, props.file],
  () => {
    content.value = null;
    single.value = null;
    fetchError.value = null;
    asFolder.value = null;
    void load();
  },
  { immediate: true },
);

const download = async (path: string): Promise<void> => {
  if (fetching.value !== null) return;
  const name = baseName(path);
  fetching.value = { name, progress: 0 };
  fetchError.value = null;
  const shown = where();
  try {
    const blob = await props.store.fetchShared(path, (fraction) => {
      if (fetching.value !== null) fetching.value.progress = fraction;
    });
    saveBlob(blob, name);
  } catch (error) {
    // Said only where it was asked for: a later folder gets no stale error.
    if (shown === where()) fetchError.value = `Could not get ${name}: ${reason(error)}`;
  } finally {
    fetching.value = null;
  }
};

// Markdown opens here; anything else downloads.
const tapFile = (path: string): void => {
  if (isMarkdown(path)) emit('open', path);
  else void download(path);
};

const rendered = computed(() => {
  const c = content.value;
  return c !== null && !c.binary && props.file !== null && isMarkdown(props.file) ? c : null;
});
const Markdown = (): VNode => sharedLinks.render(rendered.value?.content ?? '');
const percent = computed(() => `${Math.round((fetching.value?.progress ?? 0) * 100)}%`);
</script>

<template>
  <section class="shared">
    <SharedToolbar
      :path="shownPath"
      :file="shownFile"
      :paned="paned === true"
      :loading="loading"
      @enter="emit('enter', $event)"
      @back="emit('back')"
      @refresh="load"
    />
    <p v-if="fetching !== null" class="status" role="status">
      <progress :value="fetching.progress" max="1" :aria-label="`Fetching ${fetching.name}`" />
      {{ fetching.name }} {{ percent }}
    </p>
    <p v-if="fetchError !== null" class="status error" role="alert">{{ fetchError }}</p>
    <div class="body">
      <p v-if="loading" class="notice">Loading…</p>
      <p v-else-if="failure !== null" class="notice">{{ failure }}</p>
      <article v-else-if="rendered !== null" class="doc">
        <p v-if="rendered.truncated === true" class="hint">
          Showing the first part of this file; download it for the rest.
        </p>
        <Markdown />
      </article>
      <div v-else-if="shownFile !== null && (single !== null || content !== null)" class="card">
        <span class="card-name"><Icon name="file" /> {{ baseName(shownFile) }}</span>
        <span class="hint">{{ formatBytes(single?.size ?? content?.size ?? 0) }}</span>
        <button
          type="button"
          class="download"
          :disabled="fetching !== null"
          @click="download(shownFile)"
        >
          <Icon name="download" /> Download
        </button>
      </div>
      <SharedFolderList
        v-else-if="shownFile === null"
        :path="shownPath"
        :recent="recent"
        :entries="entries ?? []"
        @file="tapFile"
        @dir="emit('enter', $event)"
      />
    </div>
  </section>
</template>

<style scoped>
.shared {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.status {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  margin: 0;
  padding: 0.4rem 0.75rem;
  font-size: 0.85rem;
  border-bottom: 1px solid var(--border);
}

.status progress {
  flex: 1;
  min-width: 6rem;
}

.error {
  color: var(--danger);
}

/* Positioned, so a Markdown file's `.visually-hidden` labels (base.css, absolute) scroll and clip
   with the text rather than lengthening the page. */
.body {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.notice {
  color: var(--muted);
  text-align: center;
  margin: 2rem 0;
}

.hint {
  color: var(--muted);
  font-size: 0.85rem;
  margin: 0;
}

.doc {
  padding: 0.75rem;
  min-width: 0;
  overflow-wrap: anywhere;
}

.card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.5rem;
  margin: 0.75rem;
  padding: 0.6rem 0.8rem;
  border-radius: var(--radius);
  background: var(--panel-2);
}

.card-name {
  font-weight: 600;
  overflow-wrap: anywhere;
}
</style>
