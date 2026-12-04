<script setup lang="ts">
import { computed, onMounted, reactive, useTemplateRef } from 'vue';

import { claudeMdStarter } from './claude-md-starter.ts';
import Icon from './Icon.vue';

// A few optional questions in place of an empty `CLAUDE.md` (HarnessConfigEditor): the
// answers become a starter document handed up as a draft, which the editor's own Save writes
// to the box. Nothing here talks to the box. `focus` puts the caret on the first question when
// the operator opened it themselves; shown on its own it leaves focus where it was.

const props = defineProps<{ disabled: boolean; focus: boolean }>();
const emit = defineEmits<{ insert: [text: string]; skip: [] }>();

const answers = reactive(claudeMdStarter.blankAnswers());
const draft = computed(() => claudeMdStarter.build(answers));
const first = useTemplateRef<HTMLInputElement>('first');
const length = useTemplateRef<HTMLSelectElement>('length');

onMounted(() => {
  if (props.focus) first.value?.focus();
});

// Return in the name moves on, as a phone's Next key suggests; inside the editor's form it
// would otherwise submit it. A return that ends an IME composition is the composition's own.
const next = (event: KeyboardEvent): void => {
  if (event.isComposing) return;
  event.preventDefault();
  length.value?.focus();
};

const insert = (): void => {
  if (draft.value !== '') emit('insert', draft.value);
};
</script>

<template>
  <fieldset class="wizard" :disabled="disabled">
    <legend>Start CLAUDE.md from a few questions</legend>
    <p id="wizard-hint" class="hint">
      The file is empty. Answer any of these for a starter you can edit; nothing is saved until you
      press Save.
    </p>
    <label for="wizard-name">What should the agent call you?</label>
    <input
      id="wizard-name"
      ref="first"
      v-model="answers.name"
      type="text"
      autocomplete="off"
      autocapitalize="words"
      enterkeyhint="next"
      aria-describedby="wizard-hint"
      @keydown.enter="next"
    />
    <label for="wizard-length">How long should its answers be?</label>
    <select id="wizard-length" ref="length" v-model="answers.length">
      <option v-for="c in claudeMdStarter.lengths" :key="c.value" :value="c.value">
        {{ c.label }}
      </option>
    </select>
    <label class="check">
      <input v-model="answers.askFirst" type="checkbox" />
      <span>Ask before destructive or outward-facing actions</span>
    </label>
    <label for="wizard-conventions">Languages and conventions to respect</label>
    <textarea
      id="wizard-conventions"
      v-model="answers.conventions"
      rows="3"
      placeholder="TypeScript, strict; pnpm; no new dependencies without asking"
    />
    <label for="wizard-commits">When should it commit?</label>
    <select id="wizard-commits" v-model="answers.commits">
      <option v-for="c in claudeMdStarter.commits" :key="c.value" :value="c.value">
        {{ c.label }}
      </option>
    </select>
    <label for="wizard-other">Anything else</label>
    <textarea id="wizard-other" v-model="answers.other" rows="3" />
    <div class="actions">
      <button type="button" class="wizard-insert" :disabled="draft === ''" @click="insert">
        <Icon name="plus" /> Insert starter
      </button>
      <button type="button" class="secondary wizard-skip" @click="emit('skip')">Skip</button>
    </div>
  </fieldset>
</template>

<style scoped>
.wizard {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  margin: 0;
  min-width: 0;
}

.hint {
  color: var(--muted);
  margin: 0 0 0.25rem;
  font-size: 0.85rem;
}

label {
  color: var(--muted);
  font-size: 0.85rem;
}

.check {
  display: flex;
  gap: 0.4rem;
  align-items: center;
  color: var(--fg);
  font-size: 1rem;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 0.25rem;
}
</style>
