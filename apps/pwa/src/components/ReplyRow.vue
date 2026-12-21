<script setup lang="ts">
import { computed } from 'vue';

import type { ReplyTarget } from '../composables/useMessageReply.ts';
import Icon from './Icon.vue';

// The message the next one answers, when the operator picked Reply on a bubble: who wrote it and
// its first line, with a button to withdraw it (ComposerTrays).

const props = defineProps<{ reply: ReplyTarget }>();
defineEmits<{ unreply: [] }>();

const line = computed(() => props.reply.text.split('\n').find((l) => l.trim() !== '') ?? '');
const who = computed(() => (props.reply.from === 'user' ? 'you' : 'the agent'));
</script>

<template>
  <div class="reply">
    <span class="who">Replying to {{ who }}</span>
    <span class="line">{{ line }}</span>
    <button
      type="button"
      class="secondary icon-only"
      aria-label="Cancel reply"
      title="Cancel reply"
      @click="$emit('unreply')"
    >
      <Icon name="close" />
    </button>
  </div>
</template>

<style scoped>
.reply {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.3rem 0.5rem;
  border-left: 2px solid var(--accent);
  background: var(--panel-2);
  border-radius: var(--radius);
  font-size: 0.8rem;
}

.who {
  flex: none;
  color: var(--muted);
}

.line {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.reply button {
  padding: 0.15rem 0.4rem;
  font-size: 0.9rem;
}
</style>
