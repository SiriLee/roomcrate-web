import { createContext } from 'react';

export const modes = ['system', 'light', 'dark'] as const;
export type AppearanceMode = (typeof modes)[number];
export const colors = [
  'orange', 'blue', 'green', 'purple', 'rose', 'gray',
] as const;
export type AppearanceColor = (typeof colors)[number];
export const avatars = ['🐈', '🐼', '🦊', '🐧', '🐳', '🌵'];
export const AvatarContext = createContext(avatars[0]);
const key = 'roomcrate.appearance.v1';
export const defaults = {
  mode: 'system' as AppearanceMode,
  color: 'orange' as AppearanceColor,
  avatar: avatars[0],
};

export function readSettings() {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    return {
      mode: modes.includes(value?.mode) ? value.mode as AppearanceMode : defaults.mode,
      color: colors.includes(value?.color) ? value.color as AppearanceColor : defaults.color,
      avatar: avatars.includes(value?.avatar) ? value.avatar as string : defaults.avatar,
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: typeof defaults): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}
