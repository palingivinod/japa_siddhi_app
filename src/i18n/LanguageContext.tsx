import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import {getLanguage, saveLanguage} from '../services/language';
import {setTokenListener} from '../services/session';
import apiService from '../services/apiService';
import {
  DEFAULT_LANG,
  getDictionary,
  resolveLanguage,
  setActiveLanguage,
  translate,
  translateTitle,
  TranslationKey,
} from './index';

type Vars = Record<string, string | number>;

type LanguageContextValue = {
  language: string;
  ready: boolean;
  setAppLanguage: (code: string) => Promise<void>;
  t: (key: TranslationKey | string, vars?: Vars) => string;
  tt: (englishTitle: string) => string;
};

const LanguageContext = createContext<LanguageContextValue>({
  language: DEFAULT_LANG,
  ready: false,
  setAppLanguage: async () => undefined,
  t: key => String(key),
  tt: title => title,
});

export const LanguageProvider: React.FC<{children: React.ReactNode}> = ({
  children,
}) => {
  const [language, setLanguage] = useState(DEFAULT_LANG);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    getLanguage()
      .then(code => {
        const next = resolveLanguage(code);
        setActiveLanguage(next);
        setLanguage(next);
      })
      .finally(() => setReady(true));
  }, []);

  // Sync phone's active language to server whenever authenticated (on launch / login)
  useEffect(() => {
    const unsub = setTokenListener(token => {
      if (token) {
        getLanguage().then(code => {
          const current = resolveLanguage(code);
          apiService
            .put('/profile/settings', {languageCode: current})
            .catch(() => undefined);
        });
      }
    });
    return unsub;
  }, []);

  const setAppLanguage = useCallback(async (code: string) => {
    const next = resolveLanguage(code);
    await saveLanguage(next);
    setActiveLanguage(next);
    setLanguage(next);
    // Keep server language in sync so push/admin notifications match app language.
    try {
      await apiService.put('/profile/settings', {languageCode: next});
    } catch {
      // Offline / logged-out: local language still applies in the app UI.
    }
  }, []);

  const dict = useMemo(() => getDictionary(language), [language]);

  const t = useCallback(
    (key: TranslationKey | string, vars?: Vars) =>
      translate(dict, key as TranslationKey, vars),
    [dict],
  );

  const tt = useCallback(
    (englishTitle: string) => translateTitle(dict, englishTitle),
    [dict],
  );

  const value = useMemo(
    () => ({language, ready, setAppLanguage, t, tt}),
    [language, ready, setAppLanguage, t, tt],
  );

  return (
    <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
  );
};

export const useLanguage = () => useContext(LanguageContext);

export const useT = () => useLanguage().t;
