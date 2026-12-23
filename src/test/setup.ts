import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

import { LOCALE_STORAGE_KEY, i18n } from '../i18n';

afterEach(() => {
  cleanup();
});

afterEach(async () => {
  await i18n.changeLanguage('zh-CN');
  try {
    localStorage.removeItem(LOCALE_STORAGE_KEY);
  } catch {
    // Storage may be intentionally unavailable in a test.
  }
});
