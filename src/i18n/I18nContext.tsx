import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  LANGUAGE_OPTIONS,
  LanguageCode,
  LanguageOption,
  TRANSLATIONS,
  TranslationKey,
} from './translations';

const STORAGE_KEY = 'klivaro_lang';

const SUPPORTED_CODES = new Set<LanguageCode>(
  LANGUAGE_OPTIONS.map((l) => l.code)
);

function detectInitialLanguage(): LanguageCode {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY) as LanguageCode | null;
    if (saved && SUPPORTED_CODES.has(saved)) {
      return saved;
    }
    const navLangs = navigator.languages?.length
      ? navigator.languages
      : [navigator.language];
    for (const raw of navLangs) {
      if (!raw) continue;
      const base = raw.toLowerCase().split('-')[0] as LanguageCode;
      if (SUPPORTED_CODES.has(base)) {
        return base;
      }
    }
  } catch {
    // Fallback to English if storage/navigator unavailable
  }
  return 'en';
}

interface I18nContextValue {
  lang: LanguageCode;
  setLang: (code: LanguageCode) => void;
  t: (key: TranslationKey) => string;
  isRtl: boolean;
  currentLanguage: LanguageOption;
  languages: LanguageOption[];
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [lang, setLangState] = useState<LanguageCode>(detectInitialLanguage);

  const setLang = (code: LanguageCode) => {
    setLangState(code);
    try {
      window.localStorage.setItem(STORAGE_KEY, code);
    } catch {
      // Ignore storage failures
    }
  };

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo<I18nContextValue>(() => {
    const dict = TRANSLATIONS[lang] ?? TRANSLATIONS.en;
    const currentLanguage =
      LANGUAGE_OPTIONS.find((l) => l.code === lang) || LANGUAGE_OPTIONS[0];
    return {
      lang,
      setLang,
      t: (key: TranslationKey) => dict[key] ?? TRANSLATIONS.en[key] ?? key,
      isRtl: Boolean(currentLanguage.isRtl),
      currentLanguage,
      languages: LANGUAGE_OPTIONS,
    };
  }, [lang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    return {
      lang: 'en',
      setLang: () => {},
      t: (key: TranslationKey) => TRANSLATIONS.en[key] ?? key,
      isRtl: false,
      currentLanguage: LANGUAGE_OPTIONS[0],
      languages: LANGUAGE_OPTIONS,
    };
  }
  return ctx;
}

const LAYOUT_KEY_MAP: Record<string, TranslationKey> = {
  'split-50': 'layout_split_50',
  'split-65': 'layout_split_65',
  'split-blend': 'layout_split_blend',
  'pip-br': 'layout_pip_br',
  'pip-tr': 'layout_pip_tr',
  'pip-circle': 'layout_pip_circle',
  'full-overlay': 'layout_full_overlay',
};

const TRANSITION_KEY_MAP: Record<string, TranslationKey> = {
  none: 'tr_none',
  fade: 'tr_fade',
  'slide-left': 'tr_slide_left',
  'slide-up': 'tr_slide_up',
  'zoom-punch': 'tr_zoom_punch',
  flash: 'tr_flash',
  'wipe-split': 'tr_wipe_split',
};

const SEAM_KEY_MAP: Record<string, TranslationKey> = {
  'dark-smoke': 'seam_dark_smoke',
  'sunset-grad': 'seam_sunset_grad',
  'cyan-neon': 'seam_cyan_neon',
  'news-red': 'seam_news_red',
  'pure-frosted': 'seam_pure_frosted',
};

const CATEGORY_KEY_MAP: Record<string, TranslationKey> = {
  All: 'catAll',
  Voiceover: 'catVoiceover',
  News: 'catNews',
  Transition: 'catTransition',
  Impact: 'catImpact',
  Caption: 'catCaption',
  Reaction: 'catReaction',
  Glitch: 'catGlitch',
  Uploaded: 'catUploaded',
  'Scary / Fear': 'moodScary',
  'Happy / Joy': 'moodHappy',
  'Hype / Viral': 'moodHype',
  'Sad / Drama': 'moodSad',
  Comedy: 'moodComedy',
};

export function translateLayoutLabel(
  id: string,
  fallback: string,
  t: (k: TranslationKey) => string
): string {
  const key = LAYOUT_KEY_MAP[id];
  return key ? t(key) : fallback;
}

export function translateTransitionLabel(
  id: string,
  fallback: string,
  t: (k: TranslationKey) => string
): string {
  const key = TRANSITION_KEY_MAP[id];
  return key ? t(key) : fallback;
}

export function translateSeamLabel(
  id: string,
  fallback: string,
  t: (k: TranslationKey) => string
): string {
  const key = SEAM_KEY_MAP[id];
  return key ? t(key) : fallback;
}

export function translateCategoryLabel(
  raw: string,
  t: (k: TranslationKey) => string
): string {
  const key = CATEGORY_KEY_MAP[raw];
  return key ? t(key) : raw;
}
