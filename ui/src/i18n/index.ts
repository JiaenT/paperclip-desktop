import i18n, { type InitOptions, type Resource, type TOptions } from "i18next";
import { initReactI18next, useTranslation as useReactI18nextTranslation } from "react-i18next";

import { desktopEn, desktopZhCN } from "./desktop-locales";
import { DEFAULT_LOCALE, i18nextResources, supportedLocales } from "./locales";

export type LocalePreference = "system" | "zh-CN" | "en";
export type ResolvedLocale = "zh-CN" | "en";

export const LOCALE_STORAGE_KEY = "paperclip.locale";

export function isLocalePreference(value: unknown): value is LocalePreference {
  return value === "system" || value === "zh-CN" || value === "en";
}

export function resolveSystemLocale(): ResolvedLocale {
  if (typeof navigator === "undefined") return "en";
  const lang = navigator.language || navigator.languages?.[0] || "en";
  return /^zh\b/i.test(lang) ? "zh-CN" : "en";
}

export function resolveLocalePreference(pref: LocalePreference): ResolvedLocale {
  if (pref === "zh-CN" || pref === "en") return pref;
  return resolveSystemLocale();
}

export function getStoredLocalePreference(): LocalePreference {
  if (typeof window === "undefined") return "en";
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isLocalePreference(raw)) return raw;
  } catch {
    // Ignore storage read restrictions.
  }
  return "system";
}

export function applyLocalePreference(
  pref: LocalePreference,
  opts?: { syncElectron?: boolean },
): ResolvedLocale {
  const resolved = resolveLocalePreference(pref);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, pref);
    } catch {
      // Ignore storage write restrictions.
    }
    if (typeof document !== "undefined") {
      document.documentElement.lang = resolved;
    }
    if (opts?.syncElectron !== false) {
      const desktopBridge = (
        window as { paperclipDesktop?: { setLocale?: (locale: LocalePreference) => Promise<unknown> } }
      ).paperclipDesktop;
      void desktopBridge?.setLocale?.(pref)?.catch(() => {});
    }
  }
  if (i18n.language !== resolved) {
    void i18n.changeLanguage(resolved);
  }
  return resolved;
}

const mergedResources: Resource = {
  ...i18nextResources,
  en: {
    ...(i18nextResources.en ?? {}),
    desktop: desktopEn,
  },
  "zh-CN": {
    ...(i18nextResources["zh-CN"] ?? {}),
    desktop: desktopZhCN,
  },
};

const initialPreference = getStoredLocalePreference();
const initialResolved = resolveLocalePreference(initialPreference);

if (typeof document !== "undefined") {
  document.documentElement.lang = initialResolved;
}

const i18nextOptions: InitOptions = {
  resources: mergedResources,
  lng: initialResolved,
  fallbackLng: DEFAULT_LOCALE,
  supportedLngs: supportedLocales,
  ns: ["translation", "desktop"],
  defaultNS: "translation",
  fallbackNS: "desktop",
  interpolation: { escapeValue: false },
  returnObjects: false,
  initAsync: false,
};

void i18n.use(initReactI18next).init(i18nextOptions).catch((error: unknown) => {
  console.error("Failed to initialize i18next", error);
});

export function t(key: string, options: TOptions = {}) {
  return i18n.t(key, options);
}

export const useTranslation = useReactI18nextTranslation;
export { i18n };
