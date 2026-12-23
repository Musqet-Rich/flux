<script setup lang="ts">
import type { FluxEvent } from '@flux/protocol';

import type { ReplyTarget } from '../composables/useMessageReply.ts';
import type { DraftOffer as Offer } from '../store/held-writes.ts';
import type { PendingComment } from '../store/pending-comments.ts';
import type { PendingAttachment } from '../store/store-state.ts';
import AttachmentChips from './AttachmentChips.vue';
import CommentTray from './CommentTray.vue';
import DraftOffer from './DraftOffer.vue';
import QuickReplies from './QuickReplies.vue';
import ReplyRow from './ReplyRow.vue';

// What goes with the next message, in the rows above the box: the quick replies the session
// offers for its question (QuickReplies, ADR 0063 § 3), the operator's dropped messages on
// offer as drafts (DraftOffer, ADR 0042 § 20), the comments waiting for it (CommentTray), the
// message it answers when the operator picked Reply on a bubble (ReplyRow), and the files
// attached to it (AttachmentChips). Each row can be withdrawn from here; the Composer owns the
// data and the sending.

defineProps<{
  comments: PendingComment[];
  reply: ReplyTarget | null;
  attachments: PendingAttachment[];
  offers: Offer[];
  // The box already holds a restored message, so no other can be restored until it goes.
  restoring: boolean;
  // The session's facts in log order, for its quick replies, and how one is sent.
  events: readonly FluxEvent[];
  sendChoice: (text: string, keyboard: boolean) => Promise<boolean>;
}>();
defineEmits<{
  restore: [offer: Offer];
  dismiss: [seq: number];
  removeComment: [commentId: string];
  unreply: [];
  removeAttachment: [key: string];
  retryAttachment: [key: string];
}>();
</script>

<template>
  <QuickReplies :events="events" :send="sendChoice" />
  <DraftOffer
    :offers="offers"
    :restoring="restoring"
    @restore="$emit('restore', $event)"
    @dismiss="$emit('dismiss', $event)"
  />
  <CommentTray :comments="comments" @remove="$emit('removeComment', $event)" />
  <ReplyRow v-if="reply !== null" :reply="reply" @unreply="$emit('unreply')" />
  <AttachmentChips
    :attachments="attachments"
    @remove="$emit('removeAttachment', $event)"
    @retry="$emit('retryAttachment', $event)"
  />
</template>
