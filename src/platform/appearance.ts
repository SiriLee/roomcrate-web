import { createContext } from 'react';

export const modes = { system: '跟随系统', light: '浅色', dark: '深色' };
export const colors = {
  orange: '橙色', blue: '蓝色', green: '绿色',
  purple: '紫色', rose: '玫红', gray: '石墨',
};
// Stable wire IDs. Append new choices without reordering.
export const AvatarContext = createContext(0);
export const avatars = ['🐈', '🐼', '🦊', '🐧', '🐳', '🌵'];
const key = 'roomcrate.appearance.v1';
export const defaults = { mode: 'system', color: 'orange', avatar: avatars[0] };

export function readSettings() {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    return {
      mode: typeof value?.mode === 'string' && Object.hasOwn(modes, value.mode)
        ? value.mode as string : defaults.mode,
      color: typeof value?.color === 'string' && Object.hasOwn(colors, value.color)
        ? value.color as string : defaults.color,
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
