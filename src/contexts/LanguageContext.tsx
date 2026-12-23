import React, { createContext, useContext, useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { TFunction } from 'i18next';
// Note: i18n is already initialized in index.js via './config/i18n'

export interface AvailableLanguage {
  code: string;
  name: string;
  nativeName: string;
}

export interface LanguageContextValue {
  currentLanguage: string;
  changeLanguage: (language: string) => Promise<void>;
  t: TFunction;
  availableLanguages: AvailableLanguage[];
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export const useLanguage = (): LanguageContextValue => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};

export const LanguageProvider = ({ children }: { children: React.ReactNode }): React.ReactElement => {
  const { i18n, t } = useTranslation();
  const [currentLanguage, setCurrentLanguage] = useState<string>(
    localStorage.getItem('language') || 'en'
  );

  useEffect(() => {
    // Sync with i18n when component mounts
    if (i18n.language !== currentLanguage) {
      i18n.changeLanguage(currentLanguage);
    }
  }, [i18n, currentLanguage]);

  const changeLanguage = async (language: string): Promise<void> => {
    try {
      await i18n.changeLanguage(language);
      setCurrentLanguage(language);
      localStorage.setItem('language', language);

      // Update HTML lang attribute for accessibility
      document.documentElement.lang = language;

      console.log(`Language changed to: ${language}`);
    } catch (error) {
      console.error('Error changing language:', error);
    }
  };

  const value: LanguageContextValue = {
    currentLanguage,
    changeLanguage,
    t, // Export translation function for convenience
    availableLanguages: [
      { code: 'en', name: 'English', nativeName: 'English' },
      { code: 'es', name: 'Spanish', nativeName: 'Español' }
    ]
  };

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
};
