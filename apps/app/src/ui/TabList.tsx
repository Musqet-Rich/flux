import type { KeyboardEvent, ReactElement } from 'react';
import { useRef } from 'react';

interface Props {
  tabs: readonly { id: string; name: string }[];
  // The id of the one that is chosen, which is one of them.
  chosen: string;
  choose: (id: string) => void;
  // The id of the element of each, and of what they show.
  idOf: (id: string) => string;
  panelId: string;
}

const steps: ReadonlyMap<string, number> = new Map([
  ['ArrowLeft', -1],
  ['ArrowRight', 1],
]);

// One of them holds the focus for all, and the arrows go from one to the next.
export const TabList = ({ tabs, chosen, choose, idOf, panelId }: Props): ReactElement => {
  const list = useRef<HTMLDivElement>(null);
  const step = (event: KeyboardEvent): void => {
    const by = steps.get(event.key);
    if (by === undefined) return;
    event.preventDefault();
    const at = tabs.findIndex(({ id }) => id === chosen);
    const next = (at + by + tabs.length) % tabs.length;
    choose(tabs[next]?.id ?? chosen);
    list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label="Details" ref={list}>
      {tabs.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={idOf(id)}
          aria-selected={id === chosen}
          aria-controls={panelId}
          tabIndex={id === chosen ? 0 : -1}
          onKeyDown={step}
          onClick={() => {
            choose(id);
          }}
        >
          {name}
        </button>
      ))}
    </div>
  );
};
