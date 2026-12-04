<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';

import type { Store } from '../store/create-store.ts';
import { claudeMdStarter } from './claude-md-starter.ts';
import ClaudeMdWizard from './ClaudeMdWizard.vue';
import Icon from './Icon.vue';

// The harness's global config as two plain text areas: `~/.claude/CLAUDE.md` and
// `~/.claude/settings.json` on the box (ADR 0023 § 1). The JSON is checked here before it is sent
// and again on the box; only the fields that changed go over the wire. An empty `CLAUDE.md`
// offers a few questions instead of a blank page (ClaudeMdWizard); its answer is a draft here
// like any typing, written only by Save.

const props = defineProps<{ store: Store }>();

const claudeMd = ref('');
const settingsJson = ref('');
const busy = ref(false);
const failure = ref<string | null>(null);
// The wizard shows by itself while the box's file has been blank all along and the editor is
// blank too, until the operator inserts or skips; after that only when they ask for it, which
// also focuses it. A file the operator emptied on purpose does not bring it back.
const wizardDone = ref(false);
const wizardAsked = ref(false);
const mdBox = useTemplateRef<HTMLTextAreaElement>('mdBox');
const reopen = useTemplateRef<HTMLButtonElement>('reopen');

const stored = computed(() => props.store.state.settings?.harnessConfig ?? null);

// A field follows the box only while it has no unsaved edit: the other section's save
// replaces `settings` too and must not wipe what is being typed here.
watch(
  stored,
  (next, previous) => {
    if (claudeMd.value === (previous?.claudeMd ?? '')) claudeMd.value = next?.claudeMd ?? '';
    if (!claudeMdStarter.isBlank(next?.claudeMd ?? '')) wizardDone.value = true;
    if (settingsJson.value === (previous?.settingsJson ?? '')) {
      settingsJson.value = next?.settingsJson ?? '';
    }
  },
  { immediate: true },
);

const mdDirty = computed(() => stored.value !== null && claudeMd.value !== stored.value.claudeMd);
const jsonDirty = computed(
  () => stored.value !== null && settingsJson.value !== stored.value.settingsJson,
);
const dirty = computed(() => mdDirty.value || jsonDirty.value);

const mdBlank = computed(() => claudeMdStarter.isBlank(claudeMd.value));
const wizardOpen = computed(
  () =>
    mdBlank.value &&
    (wizardAsked.value ||
      (!wizardDone.value && claudeMdStarter.isBlank(stored.value?.claudeMd ?? ''))),
);

// Insert puts the caret in the draft; Skip leaves it on the way back to the wizard rather
// than on the textarea, which would raise a phone's keyboard unasked.
const closeWizard = async (text: string | null): Promise<void> => {
  if (text !== null) claudeMd.value = text;
  wizardDone.value = true;
  wizardAsked.value = false;
  await nextTick();
  (text === null ? reopen : mdBox).value?.focus();
};

// However it closes, asking again starts over; one closed by the box's file arriving from
// another device hands focus, if it held it, to that file rather than dropping it on the page.
watch(wizardOpen, (open) => {
  if (open) return;
  wizardAsked.value = false;
  if (mdBlank.value || (document.activeElement?.closest('.wizard') ?? null) === null) return;
  void nextTick(() => mdBox.value?.focus());
});

// The box refuses anything but a JSON object, an empty file included.
const jsonError = computed((): string | null => {
  if (!jsonDirty.value) return null;
  if (settingsJson.value.trim() === '') return 'settings.json cannot be empty';
  try {
    const parsed: unknown = JSON.parse(settingsJson.value);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? null
      : 'settings.json must be a JSON object';
  } catch (error) {
    return error instanceof Error ? error.message : 'not valid JSON';
  }
});

const save = async (): Promise<void> => {
  if (!dirty.value || jsonError.value !== null) return;
  busy.value = true;
  failure.value = null;
  const patch = {
    ...(mdDirty.value ? { claudeMd: claudeMd.value } : {}),
    ...(jsonDirty.value ? { settingsJson: settingsJson.value } : {}),
  };
  const ok = await props.store.saveSettings({ harnessConfig: patch });
  if (!ok) failure.value = props.store.state.error?.message ?? null;
  busy.value = false;
};
</script>

<template>
  <form class="harness-config" @submit.prevent="save">
    <h2>Harness config</h2>
    <p v-if="stored === null" class="hint">Loading…</p>
    <template v-else>
      <div class="editors">
        <div class="editor">
          <ClaudeMdWizard
            v-if="wizardOpen"
            :disabled="busy"
            :focus="wizardAsked"
            @insert="closeWizard"
            @skip="closeWizard(null)"
          />
          <template v-else>
            <div class="md-head">
              <label for="harness-md">
                CLAUDE.md
                <span v-if="mdDirty" class="dirty">edited</span>
              </label>
              <button
                v-if="mdBlank"
                ref="reopen"
                type="button"
                class="secondary wizard-open"
                :disabled="busy"
                @click="wizardAsked = true"
              >
                Start from questions
              </button>
            </div>
            <textarea
              id="harness-md"
              ref="mdBox"
              v-model="claudeMd"
              rows="10"
              spellcheck="false"
              :disabled="busy"
            />
          </template>
        </div>
        <div class="editor">
          <label for="harness-json">
            settings.json
            <span v-if="jsonDirty" class="dirty">edited</span>
          </label>
          <textarea
            id="harness-json"
            v-model="settingsJson"
            rows="10"
            spellcheck="false"
            :disabled="busy"
            :class="{ invalid: jsonError !== null }"
          />
          <p v-if="jsonError !== null" class="error">{{ jsonError }}</p>
        </div>
      </div>
      <button type="submit" :disabled="!dirty || jsonError !== null || busy">
        <Icon name="save" /> {{ dirty ? 'Save changes' : 'Saved' }}
      </button>
      <p v-if="failure !== null" class="error">{{ failure }}</p>
    </template>
  </form>
</template>

<style scoped>
.harness-config {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

h2 {
  font-size: 1rem;
  margin: 0 0 0.25rem;
}

.hint {
  color: var(--muted);
  margin: 0;
}

.editors {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.editor {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

/* Wide screens: edit both files side by side, each filling the column height. */
@media (min-width: 56rem) {
  .editors {
    flex-direction: row;
    align-items: stretch;
  }

  .editor {
    flex: 1;
    min-width: 0;
  }

  .editor textarea {
    flex: 1;
  }
}

.md-head {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
  justify-content: space-between;
}

.wizard-open {
  padding: 0.3rem 0.7rem;
  font-size: 0.85rem;
}

label {
  display: flex;
  gap: 0.5rem;
  align-items: baseline;
}

.dirty {
  color: var(--warn);
  font-size: 0.8rem;
}

textarea {
  font-family: var(--font-code);
  font-size: 0.85rem;
  /* Wrap long lines to the box width rather than scrolling off-screen; `anywhere` breaks
     unbroken tokens (paths, URLs) too so they never force a horizontal scrollbar. */
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

textarea.invalid {
  border-color: var(--danger);
}

.error {
  color: var(--danger);
  margin: 0;
}
</style>
