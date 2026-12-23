import { beforeEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  i18n,
  initializeLocale,
  normalizeLocale,
  readStoredLocale,
  selectLocale,
  setLocale,
  translatorFor,
  writeStoredLocale,
} from './index';
import { en, zhCN } from './resources';

function flattenKeys(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) {
    return [prefix];
  }
  return Object.entries(value).flatMap(([key, nested]) =>
    flattenKeys(nested, prefix === '' ? key : `${prefix}.${key}`),
  );
}

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]).sort();
}

describe('locale selection', () => {
  it('normalizes supported browser language tags', () => {
    expect(normalizeLocale('zh-CN')).toBe('zh-CN');
    expect(normalizeLocale('zh_TW')).toBe('zh-CN');
    expect(normalizeLocale('en-US')).toBe('en');
    expect(normalizeLocale('EN')).toBe('en');
    expect(normalizeLocale('fr-FR')).toBeNull();
    expect(normalizeLocale(null)).toBeNull();
  });

  it('prefers a persisted locale over the browser languages', () => {
    expect(selectLocale('en', ['zh-CN'])).toBe('en');
    expect(selectLocale('zh-CN', ['en-US'])).toBe('zh-CN');
  });

  it('uses the first supported browser language when no usable locale is saved', () => {
    expect(selectLocale(null, ['fr-FR', 'en-GB', 'zh-CN'])).toBe('en');
    expect(selectLocale('fr-FR', ['zh-SG', 'en'])).toBe('zh-CN');
    expect(selectLocale(undefined, ['de-DE'])).toBe(DEFAULT_LOCALE);
  });
});

describe('locale persistence', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('round-trips a supported locale and ignores corrupted values', () => {
    expect(readStoredLocale()).toBeNull();
    expect(writeStoredLocale('en')).toBe(true);
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');
    expect(readStoredLocale()).toBe('en');

    localStorage.setItem(LOCALE_STORAGE_KEY, 'not-a-locale');
    expect(readStoredLocale()).toBeNull();
  });

  it('reports storage read and write failures without throwing', () => {
    const broken = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('quota');
      },
    };
    expect(readStoredLocale(broken)).toBeNull();
    expect(writeStoredLocale('en', broken)).toBe(false);
  });
});

describe('translation resources', () => {
  it('keeps the same key tree and interpolation placeholders in every locale', () => {
    expect(flattenKeys(en).sort()).toEqual(flattenKeys(zhCN).sort());

    for (const key of flattenKeys(zhCN)) {
      const read = (root: Record<string, unknown>) =>
        key.split('.').reduce<unknown>(
          (current, part) => (current as Record<string, unknown>)[part],
          root,
        ) as string;
      expect(placeholders(read(en as Record<string, unknown>)), key).toEqual(
        placeholders(read(zhCN as Record<string, unknown>)),
      );
    }
  });

  it('falls back to Chinese and translates English on demand', () => {
    expect(translatorFor('zh-CN')('entry.create')).toBe('创建房间');
    expect(translatorFor('en')('entry.create')).toBe('Create room');
  });
});

describe('live locale switching', () => {
  beforeEach(async () => {
    localStorage.clear();
    await i18n.changeLanguage('zh-CN');
  });

  it('changes the active language, persists it, and updates the document language', async () => {
    expect(await setLocale('en')).toBe(true);
    expect(i18n.language).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');

    await i18n.changeLanguage('zh-CN');
    expect(document.documentElement.lang).toBe('zh-CN');
  });

  it('still switches when the preference cannot be persisted', async () => {
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error('quota');
    };
    try {
      expect(await setLocale('en')).toBe(false);
      expect(i18n.language).toBe('en');
    } finally {
      Storage.prototype.setItem = originalSetItem;
    }
  });

  it('applies a saved locale before the first React render', () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'en');

    try {
      expect(initializeLocale()).toBe('en');
      expect(i18n.language).toBe('en');
      expect(document.documentElement.lang).toBe('en');
    } finally {
      localStorage.removeItem(LOCALE_STORAGE_KEY);
    }
  });
});
