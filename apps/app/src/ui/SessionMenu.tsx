import type { ReactElement } from 'react';
import { useLayoutEffect, useRef } from 'react';

import type { InboxItem } from '../list/inbox.ts';
import type { MenuChoice } from '../list/menu-choices.ts';

export interface OpenMenu {
  item: InboxItem;
  // The button it belongs to.
  button: HTMLElement;
  // As they were when it was opened.
  choices: readonly MenuChoice[];
}

interface Props {
  menu: OpenMenu;
  closed: () => void;
}

const margin = 8;

// Below its button, as far as it fits on the page.
const show = (menu: HTMLElement, button: HTMLElement): void => {
  menu.showPopover();
  const at = button.getBoundingClientRect();
  const left = Math.min(at.left, innerWidth - menu.offsetWidth - margin);
  const top = Math.min(at.bottom, innerHeight - menu.offsetHeight - margin);
  menu.style.left = `${String(Math.max(margin, left))}px`;
  menu.style.top = `${String(Math.max(margin, top))}px`;
  menu.querySelector('button')?.focus();
};

// The choices for one session. The browser closes it at Escape or a tap beside it, and gives the
// focus back to the button.
export const SessionMenu = ({ menu, closed }: Props): ReactElement => {
  const { item, button, choices } = menu;
  const element = useRef<HTMLFieldSetElement>(null);

  useLayoutEffect(() => {
    if (element.current !== null) show(element.current, button);
  }, [button]);

  return (
    <fieldset
      ref={element}
      className="menu"
      popover="auto"
      aria-label={`For ${item.row.title}`}
      onToggle={({ newState }) => {
        if (newState === 'closed') closed();
      }}
    >
      {choices.map(({ label, choose }) => (
        <button
          key={label}
          type="button"
          onClick={() => {
            element.current?.hidePopover();
            // In some browsers a tap on a choice has taken the focus out of the menu, and then it is not
            // given back. A window that opens now returns it to here.
            button.focus();
            choose();
          }}
        >
          {label}
        </button>
      ))}
    </fieldset>
  );
};
