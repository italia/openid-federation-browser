import React, { createContext, useContext, useEffect, useState } from "react";
import { IntlProvider } from "react-intl";
import { getTranslations } from "./translations";

const STORAGE_KEY = "ofb.lang";

export type AppLocale = "it" | "en";

type LocaleContextValue = {
  locale: AppLocale;
  setLocale: (locale: AppLocale) => void;
};

const LocaleContext = createContext<LocaleContextValue | undefined>(undefined);

export const normalizeLocale = (lang: string | undefined | null): AppLocale =>
  (lang || "").toLowerCase().startsWith("it") ? "it" : "en";

export const readInitialLocale = (): AppLocale => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "it" || stored === "en") return stored;
  } catch {
    /* storage unavailable */
  }
  return normalizeLocale(
    typeof navigator !== "undefined" ? navigator.language : "en",
  );
};

export const LocaleProvider = ({ children }: { children: React.ReactNode }) => {
  const [locale, setLocaleState] = useState<AppLocale>(readInitialLocale);

  useEffect(() => {
    document.documentElement.lang = locale;
    try {
      localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      /* storage unavailable */
    }
  }, [locale]);

  const setLocale = (next: AppLocale) => setLocaleState(next);

  return (
    <LocaleContext.Provider value={{ locale, setLocale }}>
      <IntlProvider
        locale={locale}
        defaultLocale="en"
        messages={getTranslations(locale)}
      >
        {children}
      </IntlProvider>
    </LocaleContext.Provider>
  );
};

export const useLocale = (): LocaleContextValue => {
  const value = useContext(LocaleContext);
  if (!value) {
    throw new Error("useLocale must be used within LocaleProvider");
  }
  return value;
};
