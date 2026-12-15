import { describe, expect, it } from 'vitest';
import { SUPPORTED_LANGUAGES, translations } from './translations';

describe('i18n Translations Completeness', () => {
  it('defines all keys across all supported languages without empty values', () => {
    const englishKeys = Object.keys(translations.en).sort();
    expect(englishKeys.length).toBeGreaterThan(50);

    for (const lang of SUPPORTED_LANGUAGES) {
      const dict = translations[lang.code];
      expect(Object.keys(dict).sort()).toEqual(englishKeys);
      for (const key of englishKeys) {
        const val = dict[key as keyof typeof dict];
        expect(typeof val).toBe('string');
        expect(val.trim().length).toBeGreaterThan(0);
      }
    }
  });
});
