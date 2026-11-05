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
import { DEFAULT_SETTINGS, type AppSettings, type MyProfile } from "@/lib/data";
import { useDataApi } from "@/lib/data/provider";
import { tr } from "@/lib/i18n";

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

/** Ник и настройки студента — общие для экранов мобильного кабинета. */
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
  if (!ctx) throw new Error(tr("common.student_my_profile.usemyprofile_vnutri_myprofileprovider"));
  return ctx;
}
