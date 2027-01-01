import type { ReactElement } from 'react';

// Drawn for Flux, on a field of 24 by 24.
const drawings = {
  back: 'M19 12H5M11 6l-6 6 6 6',
  chevron: 'M9 6l6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  dots: 'M5 12h.01M12 12h.01M19 12h.01',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5L20 20',
  chat: 'M4 5h16v11H10l-4 4v-4H4z',
  send: 'M12 19V5M6 11l6-6 6 6',
  gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
  tool: 'M15 4a5 5 0 0 0-4.6 6.9L4 17.3l2.7 2.7 6.4-6.4A5 5 0 0 0 20 9l-3 2.5-3-1.5V7z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0',
  panel: 'M4 5h16v14H4zM14.5 5v14',
  big: 'M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7',
  small: 'M20 10h-6V4M4 14h6v6M14 10l6-6M10 14l-6 6',
  box: 'M4 5h16v6H4zM4 13h16v6H4zM7.5 8h.01M7.5 16h.01',
  help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 16.7h.01',
  phone: 'M7 3h10v18H7zM11 18h2',
  cross: 'M6 6l12 12M18 6L6 18',
  warning: 'M12 3.5L2.5 20h19zM12 10v4.5M12 17.2h.01',
  copy: 'M9 9h11v11H9zM5.5 15H4V4h11v1.5',
  reply: 'M9 6l-5 5 5 5M4 11h10a6 6 0 0 1 6 6v1',
  clip: 'M19 11l-7.5 7.5a4.5 4.5 0 0 1-6.4-6.4L13 4.3a3 3 0 0 1 4.2 4.2L9.5 16.2a1.5 1.5 0 0 1-2.1-2.1L14 7.5',
} as const;

export type IconName = keyof typeof drawings;

// Says nothing to a screen reader: what it is on has the label.
export const Icon = ({ name }: { name: IconName }): ReactElement => (
  <svg className={`icon icon-${name}`} viewBox="0 0 24 24" aria-hidden="true">
    <path d={drawings[name]} />
  </svg>
);
