import type { ComponentType } from 'react';

import type { AppParts } from '../page/app-parts.ts';
import { AgentSetupPage } from './AgentSetupPage.tsx';
import { AppearancePage } from './AppearancePage.tsx';
import { BoxesPage } from './BoxesPage.tsx';
import { DefaultsPage } from './DefaultsPage.tsx';
import { DevicesPage } from './DevicesPage.tsx';
import { HelpPage } from './HelpPage.tsx';
import type { IconName } from './Icon.tsx';
import { NotificationsPage } from './NotificationsPage.tsx';

export interface SettingsPage {
  // In its address, `#/settings/<id>`: small letters and dashes.
  id: string;
  name: string;
  icon: IconName;
  Page: ComponentType<{ parts: AppParts }>;
}

// Every page of the settings, in the order of the menu. One that is added here is all there: in the
// menu, at its address and on a phone.
export const settingsPages: readonly SettingsPage[] = [
  { id: 'boxes', name: 'Boxes', icon: 'box', Page: BoxesPage },
  { id: 'defaults', name: 'Defaults', icon: 'sliders', Page: DefaultsPage },
  { id: 'agent-setup', name: 'Agent setup', icon: 'tool', Page: AgentSetupPage },
  { id: 'notifications', name: 'Notifications', icon: 'bell', Page: NotificationsPage },
  { id: 'appearance', name: 'Appearance', icon: 'sun', Page: AppearancePage },
  { id: 'devices', name: 'Devices', icon: 'phone', Page: DevicesPage },
  { id: 'help', name: 'Help', icon: 'help', Page: HelpPage },
];
