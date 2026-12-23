import i18next from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';

import { en, zhCN, type TranslationSchema } from './resources';

export type { TranslationSchema };

export const SUPPORTED_LOCALES = ['zh-CN', 'en'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'zh-CN';
export const LOCALE_STORAGE_KEY = 'roomcrate.locale.v1';
export const LOCALE_LABELS: Record<Locale, string> = {
  'zh-CN': '简体中文',
  en: 'English',
};

type StringKeys<T> = {
  [K in keyof T & string]: T[K] extends string
    ? K
    : `${K}.${StringKeys<T[K]>}`;
}[keyof T & string];

export type TranslationKey = StringKeys<TranslationSchema>;
export type TranslationParams = Record<string, string | number>;
export type Translate = (
  key: TranslationKey,
  params?: TranslationParams,
) => string;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const i18n = i18next.createInstance();

void i18n.use(initReactI18next).init({
  resources: {
    'zh-CN': { translation: zhCN },
    en: { translation: en },
  },
  lng: DEFAULT_LOCALE,
  fallbackLng: DEFAULT_LOCALE,
  supportedLngs: [...SUPPORTED_LOCALES],
  load: 'currentOnly',
  initAsync: false,
  returnNull: false,
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
});

export function normalizeLocale(tag: string | null | undefined): Locale | null {
  const normalized = tag?.trim().replace(/_/g, '-').toLowerCase();
  if (!normalized) {
    return null;
  }
  if (normalized === 'zh' || normalized.startsWith('zh-')) {
    return 'zh-CN';
  }
  if (normalized === 'en' || normalized.startsWith('en-')) {
    return 'en';
  }
  return null;
}

function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function browserLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') {
    return [];
  }
  if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
    return navigator.languages;
  }
  return navigator.language ? [navigator.language] : [];
}

export function readStoredLocale(
  storage: StorageLike | null = browserStorage(),
): Locale | null {
  if (storage === null) {
    return null;
  }
  try {
    return normalizeLocale(storage.getItem(LOCALE_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeStoredLocale(
  locale: Locale,
  storage: StorageLike | null = browserStorage(),
): boolean {
  if (storage === null) {
    return false;
  }
  try {
    storage.setItem(LOCALE_STORAGE_KEY, locale);
    return true;
  } catch {
    return false;
  }
}

export function selectLocale(
  stored: string | null | undefined,
  languages: readonly string[],
): Locale {
  const persisted = normalizeLocale(stored);
  if (persisted !== null) {
    return persisted;
  }
  for (const language of languages) {
    const supported = normalizeLocale(language);
    if (supported !== null) {
      return supported;
    }
  }
  return DEFAULT_LOCALE;
}

export function setDocumentLocale(locale: Locale): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
}

i18n.on('languageChanged', (language) => {
  setDocumentLocale(normalizeLocale(language) ?? DEFAULT_LOCALE);
});

export function initializeLocale(): Locale {
  const locale = selectLocale(readStoredLocale(), browserLanguages());
  void i18n.changeLanguage(locale);
  setDocumentLocale(locale);
  return locale;
}

export async function setLocale(locale: Locale): Promise<boolean> {
  const saved = writeStoredLocale(locale);
  await i18n.changeLanguage(locale);
  return saved;
}

export function translatorFor(locale: Locale): Translate {
  const translate = i18n.getFixedT(locale);
  return (key, params) => translate(key, params ?? {}) as string;
}

export function useT(): { t: Translate; locale: Locale } {
  const { t, i18n: instance } = useTranslation();
  const locale =
    normalizeLocale(instance.resolvedLanguage) ??
    normalizeLocale(instance.language) ??
    DEFAULT_LOCALE;
  return {
    locale,
    t: (key, params) => t(key, params ?? {}) as string,
  };
}
