import { Changes } from './Changes.tsx';
import type { PanelTab } from './DetailsTabs.tsx';
import { Files } from './Files.tsx';
import { Overview } from './Overview.tsx';
import { TerminalTab } from './TerminalTab.tsx';

// The tabs of the panel beside a chat, in their order. A new one needs no more than a line here.
export const panelTabs: readonly PanelTab[] = [
  { id: 'overview', name: 'Overview', Shows: Overview },
  { id: 'changes', name: 'Changes', Shows: Changes },
  { id: 'files', name: 'Files', Shows: Files },
  { id: 'terminal', name: 'Terminal', Shows: TerminalTab },
];
