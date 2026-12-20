<script setup lang="ts">
import { ref } from 'vue';

import { useEscape } from '../composables/useEscape.ts';
import type { DeleteOptions } from '../store/session-actions.ts';
import Icon from './Icon.vue';

// The inline confirm behind "Delete…": what to remove, then, when the box refuses because the
// worktree holds work that exists nowhere else (`dirty`), the same request again with the
// box's account of what is at risk and an explicit "Discard changes". Escape cancels (useEscape).
// From the archive (`archived`) the worktree always goes: keeping it would leave the session
// already archived with nothing changed, so that delete would do nothing (ADR 0063).

const props = defineProps<{ dirty: string | null; busy: boolean; archived?: boolean }>();
const emit = defineEmits<{ confirm: [options: DeleteOptions]; cancel: [] }>();

const removeWorktree = ref(true);
const deleteBranch = ref(false);

const confirm = (discard: boolean): void => {
  emit('confirm', {
    removeWorktree: removeWorktree.value,
    deleteBranch: deleteBranch.value && removeWorktree.value,
    discard,
  });
};
const cancel = (): void => {
  emit('cancel');
};
useEscape(cancel);
</script>

<template>
  <form class="confirm" @submit.prevent="confirm(props.dirty !== null)">
    <template v-if="dirty === null">
      <p class="question">Delete this session?</p>
      <label v-if="!props.archived" class="option">
        <input v-model="removeWorktree" type="checkbox" />
        Remove worktree
      </label>
      <label class="option">
        <input v-model="deleteBranch" type="checkbox" :disabled="!removeWorktree" />
        Delete branch
      </label>
    </template>
    <template v-else>
      <p class="question dirty">{{ dirty }}</p>
      <p class="question">Discard it?</p>
    </template>
    <div class="actions">
      <button type="button" class="secondary" @click="cancel">Cancel</button>
      <button type="submit" class="danger" :disabled="busy">
        <Icon name="trash" /> {{ dirty === null ? 'Delete' : 'Discard changes' }}
      </button>
    </div>
  </form>
</template>

<style scoped>
.confirm {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.6rem 0.75rem;
  background: var(--panel-2);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}

.question {
  margin: 0;
}

.dirty {
  color: var(--warn);
  /* The box lists the commits at risk one per line. */
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.option {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  color: var(--muted);
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}

.danger {
  background: var(--danger);
  color: var(--accent-fg);
}
</style>
