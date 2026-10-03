"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type MyProfile,
  type ThemeSetting,
} from "@/lib/data";
import { useDataApi } from "@/lib/data/provider";

type Ctx = {
  /** null — ещё загружается (используются настройки по умолчанию) */
  profile: MyProfile | null;
  settings: AppSettings;
  update: (patch: {
    nickname?: string;
    settings?: AppSettings;
  }) => Promise<void>;
};

const MyProfileContext = createContext<Ctx | null>(null);

/** Применяет тему к <html data-theme>; «как в системе» следит за ОС. */
function useApplyTheme(theme: ThemeSetting) {
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const apply = () => {
      const light = theme === "light" || (theme === "system" && media.matches);
      if (light) root.dataset.theme = "light";
      else delete root.dataset.theme;
    };
    apply();
    media.addEventListener("change", apply);
    return () => {
      media.removeEventListener("change", apply);
      // Тема — только для мобильного кабинета: при уходе возвращаем тёмную
      delete root.dataset.theme;
    };
  }, [theme]);
}

/** Ник, настройки и тема студента — общие для экранов мобильного кабинета. */
export function MyProfileProvider({ children }: { children: ReactNode }) {
  const api = useDataApi();
  const [profile, setProfile] = useState<MyProfile | null>(null);

  useEffect(() => {
    let active = true;
    api.getMyProfile().then(
      (p) => active && setProfile(p),
      () => {
        // Не загрузилось — работаем с настройками по умолчанию
      },
    );
    return () => {
      active = false;
    };
  }, [api]);

  const settings = profile?.settings ?? DEFAULT_SETTINGS;
  useApplyTheme(settings.theme);

  const update = useCallback<Ctx["update"]>(
    async (patch) => {
      setProfile(await api.updateMyProfile(patch));
    },
    [api],
  );

  const value = useMemo(
    () => ({ profile, settings, update }),
    [profile, settings, update],
  );
  return (
    <MyProfileContext.Provider value={value}>
      {children}
    </MyProfileContext.Provider>
  );
}

export function useMyProfile() {
  const ctx = useContext(MyProfileContext);
  if (!ctx) throw new Error("useMyProfile — внутри MyProfileProvider");
  return ctx;
}
