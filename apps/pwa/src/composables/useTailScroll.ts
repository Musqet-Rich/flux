import type { Ref } from 'vue';
import { nextTick, ref } from 'vue';

// Keeps a timeline pinned to its end only while the operator is already there. Events land
// several times a second while an agent works, so unconditionally scrolling on each one makes
// reading anything earlier impossible. "At the tail" is measured, not assumed: within
// `threshold` px of the bottom on the last `scroll` event, re-measured after each jump. New
// content while scrolled up is counted for the "new activity" pill instead of moving the view.
//
// Room taken from the viewport is not a scroll: the status bar gains a line once the box
// answers, a phone's keyboard opens. So the height it had when last at the end counts until the
// operator leaves, or a session opened from the device's cache would hold part-way up when the
// box's rows land. Content growing is different: they opened something there and are reading it.
// In a chat shorter than its viewport the blank under the rows counts as room too, so a detail
// opened there after the viewport shrank can still be scrolled past.

const threshold = 32;

export interface TailScroll {
  scroller: Ref<HTMLElement | null>;
  atTail: Ref<boolean>;
  behind: Ref<boolean>;
  unread: Ref<number>;
  measure: () => void;
  follow: (added: number) => Promise<void>;
  jump: () => Promise<void>;
  reset: () => void;
}

const nearBottom = (el: HTMLElement, height: number): boolean =>
  el.scrollHeight - el.scrollTop - height <= threshold;

export const useTailScroll = (): TailScroll => {
  const scroller = ref<HTMLElement | null>(null);
  const atTail = ref(true);
  const behind = ref(false);
  const unread = ref(0);
  // The viewport's height when last at the end, less what has been scrolled down since; 0 once
  // scrolled up from it.
  let room = 0;

  const reset = (): void => {
    atTail.value = true;
    behind.value = false;
    unread.value = 0;
  };

  const measure = (): void => {
    const el = scroller.value;
    if (el === null) return;
    const atEnd = nearBottom(el, el.clientHeight);
    atTail.value = atEnd || nearBottom(el, room);
    if (atEnd) room = el.clientHeight;
    else room = atTail.value ? Math.min(room, el.scrollHeight - el.scrollTop) : 0;
    if (atTail.value) reset();
  };

  const jump = async (): Promise<void> => {
    await nextTick();
    const el = scroller.value;
    if (el !== null) {
      el.scrollTop = el.scrollHeight;
      room = el.clientHeight;
    }
    reset();
  };

  // Measured again here, not only on `scroll`: the geometry can change without a scroll event
  // (the keyboard opening on a phone, the composer growing), and the watchers run before the DOM
  // takes the new content, so this reads where the operator was when it arrived.
  const follow = async (added: number): Promise<void> => {
    measure();
    if (atTail.value) {
      await jump();
      return;
    }
    behind.value = true;
    unread.value += added;
  };

  return { scroller, atTail, behind, unread, measure, follow, jump, reset };
};
