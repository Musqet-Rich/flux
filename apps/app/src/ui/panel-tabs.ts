import type { PanelTab } from './DetailsTabs.tsx';
import { Overview } from './Overview.tsx';

// The tabs of the panel beside a chat, in their order. A new one needs no more than a line here.
export const panelTabs: readonly PanelTab[] = [
  { id: 'overview', name: 'Overview', Shows: Overview },
];
