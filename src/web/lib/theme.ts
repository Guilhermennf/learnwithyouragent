import { useState } from 'react';

export type Theme = 'light' | 'dark' | 'auto';
const now = () => (document.documentElement.dataset.theme ?? 'light') as Theme;

/** Light, dark or the same as the device. Kept on this device only, because a phone in bed and a computer at work are different. public/theme.js reads it back. */
export function useTheme() {
  const [theme, set] = useState<Theme>(now);
  const change = (to: Theme) => { document.documentElement.dataset.theme = to; set(to); try { localStorage.setItem('theme', to); } catch { /* it still holds until the page closes */ } };
  return [theme, change] as const;
}
