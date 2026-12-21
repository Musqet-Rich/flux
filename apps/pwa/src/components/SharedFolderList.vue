<script setup lang="ts">
import type { SharedEntry, SharedFile } from '@flux/protocol';

import { useToday } from '../composables/useToday.ts';
import { formatBytes } from './format-bytes.ts';
import Icon from './Icon.vue';
import { messageTime } from './message-time.ts';

// The shared folder's lists (SharedFilesView.vue): Recent, at the root only (`recent` null
// elsewhere), each file with the session that wrote it and when; then the folder `path`, folders
// first. A tap asks for a file or a folder by its path from the root; what that does is the
// view's.

const props = defineProps<{
  path: string;
  recent: SharedFile[] | null;
  entries: SharedEntry[];
}>();
const emit = defineEmits<{ file: [path: string]; dir: [path: string] }>();

const today = useToday();
const when = (iso: string) => messageTime(iso, today.value);
const writer = (f: SharedFile): string | null =>
  f.writer === undefined ? null : (f.writer.title ?? f.writer.session);

const tap = (entry: SharedEntry): void => {
  const full = props.path === '' ? entry.name : `${props.path}/${entry.name}`;
  if (entry.kind === 'dir') emit('dir', full);
  else emit('file', full);
};
</script>

<template>
  <section v-if="recent !== null" class="group" aria-label="Recent">
    <h2>Recent</h2>
    <p v-if="recent.length === 0" class="hint">No files yet.</p>
    <ul v-else class="list">
      <li v-for="f in recent" :key="f.path">
        <button type="button" class="entry recent" @click="emit('file', f.path)">
          <span class="name">{{ f.path }}</span>
          <span class="meta">
            <span v-if="writer(f) !== null" class="writer">{{ writer(f) }}</span>
            <time :datetime="f.modifiedAt" :title="when(f.modifiedAt)?.full">{{
              when(f.modifiedAt)?.short
            }}</time>
          </span>
        </button>
      </li>
    </ul>
  </section>
  <section class="group" aria-label="Folder">
    <h2 v-if="recent !== null">Folder</h2>
    <p v-if="entries.length === 0" class="hint">Empty folder.</p>
    <ul v-else class="list">
      <li v-for="e in entries" :key="e.name">
        <button type="button" class="entry" :class="e.kind" @click="tap(e)">
          <span class="name">{{ e.name }}</span>
          <span v-if="e.kind === 'dir'" class="chev"><Icon name="forward" /></span>
          <span v-else class="meta">{{ formatBytes(e.size) }}</span>
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.hint {
  color: var(--muted);
  font-size: 0.85rem;
}

.group > h2,
.group > .hint {
  margin: 0;
  padding: 0.6rem 0.75rem 0.3rem;
}

h2 {
  font-size: 0.8rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--muted);
}

.list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.list > li {
  border-bottom: 1px solid var(--border);
}

/* The name takes the row and wraps anywhere; on a narrow phone the writer and time drop under it. */
.entry {
  width: 100%;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.6rem;
  align-items: center;
  background: transparent;
  color: var(--fg);
  border-radius: 0;
  padding: 0.6rem 0.75rem;
  text-align: left;
}

.name {
  flex: 1 1 12rem;
  min-width: 0;
  overflow-wrap: anywhere;
  font-family: var(--font-code);
  font-size: 0.85rem;
}

.entry.dir .name {
  color: var(--accent);
}

.meta {
  flex: none;
  display: inline-flex;
  gap: 0.5rem;
  color: var(--muted);
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
}

.writer {
  max-width: 12rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chev {
  flex: none;
  display: inline-flex;
  color: var(--muted);
}
</style>
