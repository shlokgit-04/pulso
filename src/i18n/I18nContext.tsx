import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { LanguageCode } from '../types/pulso';
import {
  SUPPORTED_LANGUAGES,
  formatTranslation,
  translations,
  type TranslationDict,
} from './translations';

interface I18nContextValue {
  language: LanguageCode;
  dir: 'ltr' | 'rtl';
  dict: TranslationDict;
  setLanguage: (lang: LanguageCode) => void;
  t: (key: keyof TranslationDict, params?: Record<string, string | number>) => string;
}

const STORAGE_KEY = 'pulso_language';

function readStoredLanguage(): LanguageCode {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (val && val in translations) {
      return val as LanguageCode;
    }
  } catch {
    // ignore storage access issues
  }
  return 'en';
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<LanguageCode>(readStoredLanguage);

  const meta = SUPPORTED_LANGUAGES.find((l) => l.code === language) ?? SUPPORTED_LANGUAGES[0]!;
  const dict = translations[language] ?? translations.en;

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = meta.dir;
    try {
      localStorage.setItem(STORAGE_KEY, language);
    } catch {
      // ignore storage write failures
    }
  }, [language, meta.dir]);

  const setLanguage = useCallback((lang: LanguageCode) => {
    if (lang in translations) {
      setLanguageState(lang);
    }
  }, []);

  const t = useCallback(
    (key: keyof TranslationDict, params?: Record<string, string | number>): string => {
      return formatTranslation(dict, key, params);
    },
    [dict],
  );

  return (
    <I18nContext.Provider value={{ language, dir: meta.dir, dict, setLanguage, t }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within I18nProvider');
  }
  return ctx;
}
