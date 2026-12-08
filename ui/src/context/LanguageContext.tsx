import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  applyLocalePreference,
  getStoredLocalePreference,
  i18n,
  isLocalePreference,
  resolveLocalePreference,
  type LocalePreference,
  type ResolvedLocale,
} from "@/i18n";
import {
  installDomAutoTranslator,
  type DomAutoTranslatorController,
} from "@/i18n/dom-translator";

interface LanguageContextValue {
  preference: LocalePreference;
  locale: ResolvedLocale;
  setPreference: (pref: LocalePreference) => void;
}

const LanguageContext = createContext<LanguageContextValue | undefined>(undefined);

type DesktopBridge = {
  getState?: () => Promise<{ config?: { locale?: LocalePreference }; resolvedLocale?: ResolvedLocale }>;
  onStatus?: (
    listener: (state: { config?: { locale?: LocalePreference }; resolvedLocale?: ResolvedLocale }) => void,
  ) => () => void;
};

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<LocalePreference>(() => getStoredLocalePreference());
  const [locale, setLocaleState] = useState<ResolvedLocale>(() =>
    resolveLocalePreference(getStoredLocalePreference()),
  );
  const translatorRef = useRef<DomAutoTranslatorController | null>(null);
  const localeRef = useRef<ResolvedLocale>(locale);
  localeRef.current = locale;

  useEffect(() => {
    if (typeof document === "undefined" || !document.body) return;
    const translator = installDomAutoTranslator(document.body);
    translatorRef.current = translator;
    translator.setLocale(localeRef.current);
    return () => {
      translator.dispose();
      translatorRef.current = null;
    };
  }, []);

  useEffect(() => {
    translatorRef.current?.setLocale(locale);
  }, [locale]);

  const setPreference = useCallback((nextPref: LocalePreference) => {
    setPreferenceState(nextPref);
    const resolved = applyLocalePreference(nextPref, { syncElectron: true });
    setLocaleState(resolved);
  }, []);

  useEffect(() => {
    const onLanguageChanged = (lng: string) => {
      setLocaleState(lng === "zh-CN" ? "zh-CN" : "en");
    };
    i18n.on("languageChanged", onLanguageChanged);
    return () => {
      i18n.off("languageChanged", onLanguageChanged);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const bridge = (window as { paperclipDesktop?: DesktopBridge }).paperclipDesktop;
    if (!bridge) return;

    const applyFromDesktopState = (state?: {
      config?: { locale?: LocalePreference };
      resolvedLocale?: ResolvedLocale;
    }) => {
      const nextPref = state?.config?.locale;
      if (!isLocalePreference(nextPref)) return;
      setPreferenceState(nextPref);
      const nextResolved =
        state?.resolvedLocale === "zh-CN" || state?.resolvedLocale === "en"
          ? state.resolvedLocale
          : resolveLocalePreference(nextPref);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem("paperclip.locale", nextPref);
        } catch {
          // Ignore storage failure
        }
        document.documentElement.lang = nextResolved;
      }
      if (i18n.language !== nextResolved) {
        void i18n.changeLanguage(nextResolved);
      }
      setLocaleState(nextResolved);
    };

    void bridge.getState?.().then(applyFromDesktopState).catch(() => {});
    const unsubscribe = bridge.onStatus?.(applyFromDesktopState);
    return () => {
      unsubscribe?.();
    };
  }, []);

  const value = useMemo(
    () => ({
      preference,
      locale,
      setPreference,
    }),
    [preference, locale, setPreference],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error("useLanguage must be used within LanguageProvider");
  }
  return ctx;
}

export function useOptionalLanguage() {
  return useContext(LanguageContext);
}
