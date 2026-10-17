"use client";

import type { ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { DataSourceProvider } from "./provider";
import { createSupabaseData } from "./supabase";

const createRemote = () => createSupabaseData(createClient);

/** База Supabase под сессией пользователя (что видно — решает RLS). */
export function SupabaseDataProvider({ children }: { children: ReactNode }) {
  return (
    <DataSourceProvider create={createRemote}>{children}</DataSourceProvider>
  );
}
