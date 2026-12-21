<script setup lang="ts">
import type { SessionSummary } from '@flux/protocol';
import { computed, ref } from 'vue';

import type { Store } from '../store/create-store.ts';
import { enterKey } from './enter-key.ts';
import Icon from './Icon.vue';

// "Ask about Flux" (ADR 0008), at the top of the Help page: the operator types a question; Send
// opens a daemon-managed Help session seeded with it, which the page navigates to. The device's
// send key (enter-key.ts) submits. On failure the text stays and the box's message shows. It
// does not take the focus, so a phone's keyboard does not cover the manual on open.

const props = defineProps<{ store: Store }>();
const emit = defineEmits<{ created: [session: SessionSummary] }>();

const text = ref('');
const busy = ref(false);
const failure = ref<string | null>(null);
const box = ref<HTMLTextAreaElement | null>(null);

const canSend = computed(() => text.value.trim() !== '' && !busy.value);

const submit = async (): Promise<void> => {
  if (!canSend.value) return;
  busy.value = true;
  failure.value = null;
  try {
    const summary = await props.store.createHelpSession(text.value);
    emit('created', summary);
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error);
  } finally {
    busy.value = false;
  }
};

const onKeydown = (event: KeyboardEvent): void => {
  if (enterKey.keydown(props.store.state.sendKey, canSend.value, event, box.value)) void submit();
};

const onLineBreak = (event: InputEvent): void => {
  if (enterKey.lineBreak(props.store.state.sendKey, canSend.value, event, box.value)) {
    void submit();
  }
};
</script>

<template>
  <div class="ask">
    <label class="label" for="help-question">Ask a question about Flux</label>
    <textarea
      id="help-question"
      ref="box"
      v-model="text"
      rows="2"
      :disabled="busy"
      placeholder="e.g. How do I pair a new device?"
      @keydown="onKeydown"
      @beforeinput="onLineBreak"
    />
    <p v-if="failure !== null" class="error">{{ failure }}</p>
    <div class="actions">
      <button type="button" :disabled="!canSend" @click="submit">
        <Icon name="send" /> {{ busy ? 'Sending…' : 'Send' }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.ask {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.75rem;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}

.label {
  color: var(--muted);
  font-size: 0.85rem;
}

textarea {
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
}

.actions {
  display: flex;
  justify-content: flex-end;
}

.error {
  color: var(--danger);
  margin: 0;
}
</style>
