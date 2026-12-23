<script setup lang="ts">
import type { Commit, FileStatus } from '@flux/protocol';
import { computed, onMounted, ref } from 'vue';

import { useLogFold } from '../composables/useLogFold.ts';
import { conventionalCommit } from '../git/conventional-commit.ts';
import type { Store } from '../store/create-store.ts';
import { sessionPr } from '../store/session-pr.ts';
import Icon from './Icon.vue';

// Commit, push and open a PR from the changes screen (prd.md § P2). One action at a time; a
// failure shows here and in the status bar; `done` tells the parent to refresh the file list.
// The PR link comes from the log (`pr.published`), which the box writes whether this screen or
// the agent opened it, so both paths show the same thing.

// `selected` is the ticked files; a rename among them commits under both its paths, or the
// deletion of the old one would be left behind.
const props = defineProps<{
  store: Store;
  session: string;
  selected: Pick<FileStatus, 'path' | 'from'>[];
}>();
const emit = defineEmits<{ done: [] }>();

type Action = 'commit' | 'push' | 'pr';

const message = ref('');
const chosenTitle = ref<string | null>(null);
const body = ref('');
const draft = ref(false);
const busy = ref<Action | null>(null);
const failure = ref<string | null>(null);
const commits = ref<Commit[]>([]);
// `git.log` lists the session's own commits beyond its base; a page of 20 is enough to find a
// Conventional Commit subject behind a few "wip" ones, and costs one small `git log`.
const logLimit = 20;

const summary = computed(() => props.store.state.sessions.find((s) => s.session === props.session));
const pr = useLogFold(() => props.store.state.logs[props.session]?.facts.list ?? [], sessionPr);
const prUrl = computed(() => pr.value?.url ?? null);
const last = computed(() => commits.value[0] ?? null);
// The PR title starts as the newest Conventional Commit subject (the squash commit takes the
// title, so the agent's own subject is the one CI already accepts), else the session title,
// and becomes whatever the operator types; a refreshed log moves an unedited default along.
const title = computed({
  get: () =>
    chosenTitle.value ??
    conventionalCommit.latest(commits.value)?.subject ??
    summary.value?.title ??
    '',
  set: (value: string) => {
    chosenTitle.value = value;
  },
});
const idle = computed(() => busy.value === null);
const canCommit = computed(() => idle.value && message.value.trim() !== '');
const canPr = computed(() => idle.value && title.value.trim() !== '');
// A hint, not a gate: other repositories may not check titles at all.
const titleHint = computed(() =>
  title.value.trim() === '' || conventionalCommit.matches(title.value.trim())
    ? ''
    : "Not a Conventional Commit; the repo's CI may reject it",
);
const commitLabel = computed(() =>
  props.selected.length === 0 ? 'Commit all' : `Commit ${props.selected.length} selected`,
);
const lastLine = computed(() =>
  last.value === null ? '' : `${last.value.sha.slice(0, 7)} ${last.value.subject}`,
);

const loadLog = async (): Promise<void> => {
  try {
    const result = await props.store.call('git.log', { session: props.session, limit: logLimit });
    commits.value = result.commits;
  } catch {
    // No log yet (or offline); the status bar reports connection trouble.
  }
};

const run = async (action: Action, act: () => Promise<boolean>): Promise<void> => {
  if (busy.value !== null) return;
  busy.value = action;
  failure.value = null;
  const ok = await act();
  if (!ok) failure.value = props.store.state.error?.message ?? `${action} failed`;
  busy.value = null;
};

const commit = (): Promise<void> =>
  run('commit', async () => {
    const chosen = props.selected.flatMap((f) =>
      f.from === undefined ? [f.path] : [f.path, f.from],
    );
    const paths = chosen.length === 0 ? undefined : chosen;
    const sha = await props.store.commit(props.session, message.value.trim(), paths);
    if (sha === null) return false;
    message.value = '';
    await loadLog();
    emit('done');
    return true;
  });

const push = (): Promise<void> =>
  run('push', async () => {
    const pushed = await props.store.push(props.session);
    if (pushed === null) return false;
    await loadLog();
    emit('done');
    return true;
  });

const openPr = (): Promise<void> =>
  run('pr', async () => {
    const text = body.value.trim();
    const url = await props.store.openPr(props.session, {
      title: title.value.trim(),
      ...(text === '' ? {} : { body: text }),
      ...(draft.value ? { draft: true } : {}),
    });
    return url !== null;
  });

onMounted(() => {
  void loadLog();
});
</script>

<template>
  <section class="actions">
    <p v-if="last !== null" class="last">{{ lastLine }}</p>
    <textarea
      id="commit-message"
      v-model="message"
      rows="2"
      placeholder="Commit message"
      aria-label="Commit message"
      :disabled="!idle"
    />
    <div class="row">
      <button type="button" class="commit" :disabled="!canCommit" @click="commit">
        <Icon name="commit" /> {{ commitLabel }}
      </button>
      <button type="button" class="push secondary" :disabled="!idle" @click="push">
        <Icon name="push" /> Push
      </button>
    </div>
    <details class="pr">
      <summary>Open PR</summary>
      <input
        id="pr-title"
        v-model="title"
        type="text"
        autocomplete="off"
        placeholder="Title"
        aria-label="Pull request title"
        :disabled="!idle"
      />
      <!-- Always rendered: a live region only announces text added to a region already in
           the accessibility tree, and an empty `p` with no margin takes no space. -->
      <p class="hint" aria-live="polite">{{ titleHint }}</p>
      <textarea
        id="pr-body"
        v-model="body"
        rows="3"
        placeholder="Body (optional)"
        aria-label="Pull request body"
        :disabled="!idle"
      />
      <div class="row">
        <label class="draft"
          ><input v-model="draft" type="checkbox" :disabled="!idle" /> Draft</label
        >
        <button type="button" class="open-pr" :disabled="!canPr" @click="openPr">
          <Icon name="pullRequest" /> Open PR
        </button>
      </div>
      <p v-if="prUrl !== null" class="url">
        <a :href="prUrl" target="_blank" rel="noopener noreferrer">{{ prUrl }}</a>
      </p>
    </details>
    <p v-if="failure !== null" class="error">{{ failure }}</p>
  </section>
</template>

<style scoped>
.actions {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.6rem 0.75rem;
  border-top: 1px solid var(--border);
  background: var(--panel);
}

.last {
  margin: 0;
  color: var(--muted);
  font-family: var(--font-code);
  font-size: 0.8rem;
  overflow-wrap: anywhere;
}

.row {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}

.row .commit {
  flex: 1;
}

.pr {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.pr summary {
  cursor: pointer;
  color: var(--muted);
}

.draft {
  flex: 1;
  display: flex;
  gap: 0.4rem;
  align-items: center;
}

.hint {
  margin: 0;
  color: var(--muted);
  font-size: 0.8rem;
}

.url {
  margin: 0;
  overflow-wrap: anywhere;
}

.url a {
  color: var(--accent);
}

.error {
  margin: 0;
  color: var(--danger);
}
</style>
