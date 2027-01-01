import type { Entry, Message, QueueItem } from '@flux/protocol';
import type { ReactElement } from 'react';
import { useId, useRef } from 'react';

import { editStands } from '../chat/edit-stands.ts';
import type { Edit, Edits } from '../chat/edits.ts';
import { useBringBack } from '../hooks/useBringBack.ts';
import { useFocusOnce } from '../hooks/useFocusOnce.ts';
import type { AppParts } from '../page/app-parts.ts';
import { EditButtons } from './EditButtons.tsx';
import { MessageField } from './MessageField.tsx';
import type { ReplyChipProps } from './ReplyChip.tsx';
import { ReplyChip } from './ReplyChip.tsx';

export interface EditProps {
  edit: Edit;
  // Missing if it does not wait any more.
  item: QueueItem | undefined;
  entries: readonly Entry[];
  edits: Edits;
  parts: Pick<AppParts, 'actions' | 'attached' | 'drafts' | 'sought'>;
  names: ReplyChipProps['names'];
  // How the change stands that is on its way.
  asked: string | undefined;
  isTouch: boolean;
  // The operator has just begun, here and now.
  isNew: boolean;
  // The operator goes on in the message box.
  toBox: () => void;
}

const wordsOf = (state: Edit['state'], note: string, asked: string | undefined): string =>
  ({
    loading: 'Loading all of it.',
    cut: `All of it could not be loaded, so it can't be changed now.`,
    open: note,
    sent: asked ?? '',
    called_off: 'Your change is being withdrawn.',
  })[state];

const doing = (
  { edit, edits, parts: { actions }, toBox }: EditProps,
  now: Message | undefined,
): Record<'save' | 'drop' | 'callOff', () => void> & { bring: () => boolean } => {
  const { id, session, text, seen } = edit;
  const drop = (): void => {
    edits.drop(id);
  };
  return {
    drop,
    save: () => {
      if (now !== undefined) edits.save(id, now);
    },
    callOff: () => {
      edits.callOff(id);
    },
    bring: () => {
      const isBrought = actions.writeOn(session, text, seen.reply ?? undefined);
      if (isBrought) {
        drop();
        toBox();
      }
      return isBrought;
    },
  };
};

// A message of the queue while it is being changed. What is typed stays, whatever becomes of the
// message meanwhile.
export const EditMessage = (props: EditProps): ReactElement => {
  const { edit, item, entries, edits, parts, names, asked, isTouch, isNew } = props;
  const { id, session, text, state, seen } = edit;
  const { stays, attempt } = useBringBack(parts, session, seen.reply ?? undefined);
  const { now, note } = editStands(edit, item, entries);
  const { reply } = now ?? seen;
  const field = useRef<HTMLTextAreaElement>(null);
  const about = useId();
  const isOpen = state === 'open';
  useFocusOnce(field, isNew && isOpen);
  const { save, drop, callOff, bring } = doing(props, now);
  return (
    <div className="waits">
      {/* A change leaves it as it is. */}
      {reply && <ReplyChip {...{ reply, names, parts }} />}
      <div className="edits">
        <MessageField
          {...{ text, isTouch, field, about }}
          label="Change the message"
          hint=""
          isStill={!isOpen}
          submit={save}
          change={(next) => {
            edits.write(id, next);
          }}
        />
      </div>
      <div className="acts">
        <output id={about} className="small muted">
          {wordsOf(state, note, asked)}
          {stays === undefined ? null : ` ${stays}`}
        </output>
        <EditButtons
          save={isOpen && now !== undefined ? save : undefined}
          putInBox={
            isOpen && now === undefined
              ? () => {
                  attempt(bring);
                }
              : undefined
          }
          callOff={state === 'sent' ? callOff : undefined}
          drop={state === 'sent' || state === 'called_off' ? undefined : drop}
        />
      </div>
    </div>
  );
};
