"use client";

import type { ReactNode } from "react";
import { createDataApi } from "./api";
import { DataSourceProvider, type DataContextValue } from "./provider";
import { createLocalStore, localStatus } from "./store";

function createLocal(): DataContextValue {
  const store = createLocalStore();
  return { store, status: localStatus, api: createDataApi(store) };
}

/** Демо без Supabase: данные — localStorage (store.ts), сервер видит seed. */
export function LocalDataProvider({ children }: { children: ReactNode }) {
  return (
    <DataSourceProvider create={createLocal}>{children}</DataSourceProvider>
  );
}
