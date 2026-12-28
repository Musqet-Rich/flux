import type { ReactElement } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';

import type { InboxItem } from '../list/inbox.ts';
import type { InboxPlaces } from '../list/inbox-places.ts';
import { menuChoices } from '../list/menu-choices.ts';

export interface OpenMenu {
  item: InboxItem;
  // The button it belongs to.
  button: HTMLElement;
}

interface Props {
  menu: OpenMenu;
  places: InboxPlaces;
  // Something was chosen, and it has been asked for.
  chosen: () => void;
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
export const SessionMenu = ({ menu, places, chosen, closed }: Props): ReactElement => {
  const { item, button } = menu;
  const element = useRef<HTMLFieldSetElement>(null);
  const [choices] = useState(() => menuChoices(item, places, Date.now()));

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
            choose();
            chosen();
          }}
        >
          {label}
        </button>
      ))}
    </fieldset>
  );
};
