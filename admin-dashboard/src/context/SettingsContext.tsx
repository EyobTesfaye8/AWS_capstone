import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  loadSettings,
  resetSettings as resetStoredSettings,
  saveSettings as saveStoredSettings,
} from '../api/settingsStorage';
import type { AppSettings } from '../types/rag';

interface SettingsContextValue {
  settings: AppSettings;
  updateSettings: (next: AppSettings) => void;
  resetSettings: () => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  const updateSettings = (next: AppSettings) => {
    saveStoredSettings(next);
    setSettings(loadSettings());
  };

  const resetSettings = () => {
    const defaults = resetStoredSettings();
    setSettings(defaults);
  };

  const value = useMemo(
    () => ({ settings, updateSettings, resetSettings }),
    [settings],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
}
