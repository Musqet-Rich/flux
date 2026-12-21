<script setup lang="ts">
import { computed } from 'vue';

import Icon from './Icon.vue';

// The Shared view's strip (SharedFilesView.vue): Back, the crumbs from the folder's root to the
// folder or file shown, and Refresh. Back leaves an open file for its folder, a folder for its
// parent, and the root for the chat, except `paned` beside it, where the chat is right there.

const props = defineProps<{
  path: string;
  file: string | null;
  paned: boolean;
  loading: boolean;
}>();
const emit = defineEmits<{ enter: [path: string]; back: []; refresh: [] }>();

const crumbs = computed(() =>
  props.path
    .split('/')
    .filter((seg) => seg !== '')
    .map((name, i, all) => ({ name, path: all.slice(0, i + 1).join('/') })),
);
const fileName = computed(() => props.file?.slice(props.file.lastIndexOf('/') + 1) ?? null);

const backLabel = computed(() => {
  if (props.file !== null) return 'Back to the folder';
  return props.path === '' ? 'Back to session' : 'Up one directory';
});
const showBack = computed(() => props.file !== null || props.path !== '' || !props.paned);
const back = (): void => {
  if (props.file !== null) return emit('enter', props.path);
  if (props.path === '') return emit('back');
  const cut = props.path.lastIndexOf('/');
  emit('enter', cut === -1 ? '' : props.path.slice(0, cut));
};
</script>

<template>
  <div class="toolbar">
    <button
      v-if="showBack"
      type="button"
      class="secondary icon-only"
      :aria-label="backLabel"
      :title="backLabel"
      @click="back"
    >
      <Icon name="back" />
    </button>
    <nav class="crumbs" aria-label="Shared folder">
      <button type="button" class="crumb" @click="emit('enter', '')">Shared</button>
      <template v-for="c in crumbs" :key="c.path">
        <span class="sep">/</span>
        <button type="button" class="crumb" @click="emit('enter', c.path)">{{ c.name }}</button>
      </template>
      <template v-if="fileName !== null">
        <span class="sep">/</span>
        <span class="crumb current">{{ fileName }}</span>
      </template>
    </nav>
    <button
      type="button"
      class="secondary icon-only"
      aria-label="Refresh"
      title="Refresh"
      :disabled="loading"
      @click="emit('refresh')"
    >
      <Icon name="refresh" />
    </button>
  </div>
</template>

<style scoped>
.toolbar {
  flex: none;
  display: flex;
  gap: 0.5rem;
  align-items: center;
  padding: 0.4rem 0.75rem;
  border-bottom: 1px solid var(--border);
}

.crumbs {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.15rem;
  overflow: hidden;
}

.crumb {
  background: transparent;
  color: var(--muted);
  border-radius: 0;
  padding: 0.1rem 0.15rem;
  font-family: var(--font-code);
  font-size: 0.85rem;
  overflow-wrap: anywhere;
}

.crumb.current {
  color: var(--fg);
}

.sep {
  color: var(--muted);
  font-size: 0.85rem;
}
</style>
