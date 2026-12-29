import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AppState } from "./types";

declare global {
  interface ImportMeta {
    env: Record<string, string | undefined>;
  }
}

export const SYNC_TABLE = "user_app_state";

export interface RemoteSnapshot {
  state: AppState;
  updatedAt: string;
}

export class SnapshotConflictError extends Error {
  constructor() {
    super("Облачная версия данных изменилась во время сохранения.");
    this.name = "SnapshotConflictError";
  }
}

let supabaseClient: SupabaseClient | null = null;

function getEnvValue(name: string) {
  const env = import.meta.env as Record<string, string | undefined>;
  return env[name];
}

export function getSupabaseClient(): SupabaseClient | null {
  const url = getEnvValue("VITE_SUPABASE_URL");
  const key = getEnvValue("VITE_SUPABASE_ANON_KEY");

  if (!url || !key) return null;
  if (supabaseClient) return supabaseClient;

  supabaseClient = createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return supabaseClient;
}

export async function loadRemoteSnapshot(userId: string): Promise<RemoteSnapshot | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const { data, error } = await client
    .from(SYNC_TABLE)
    .select("payload, updated_at")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    window.dispatchEvent(new CustomEvent("moe-cafe-sync-error", { detail: { message: "Не удалось загрузить данные из облака." } }));
    throw error;
  }

  if (!data) return null;

  const payload = typeof data.payload === "string" ? JSON.parse(data.payload) : data.payload;
  return {
    state: payload as AppState,
    updatedAt: String(data.updated_at ?? ""),
  };
}

export async function saveRemoteSnapshot(userId: string, state: AppState, expectedUpdatedAt: string | null): Promise<string> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Синхронизация с Supabase не настроена.");

  const expectedTimestamp = expectedUpdatedAt === null ? null : Date.parse(expectedUpdatedAt);
  if (expectedUpdatedAt !== null && Number.isNaN(expectedTimestamp)) {
    throw new Error("Не удалось сохранить данные: некорректная версия облачной записи.");
  }
  const updatedAt = new Date(Math.max(Date.now(), (expectedTimestamp ?? 0) + 1)).toISOString();
  const row = { user_id: userId, payload: state, updated_at: updatedAt };

  if (expectedUpdatedAt === null) {
    const { data, error } = await client
      .from(SYNC_TABLE)
      .insert(row)
      .select("updated_at")
      .maybeSingle();

    if (error?.code === "23505") throw new SnapshotConflictError();
    if (error) throw error;
    if (!data) throw new Error("Supabase не подтвердил сохранение данных.");
    return String(data.updated_at);
  }

  const { data, error } = await client
    .from(SYNC_TABLE)
    .update(row)
    .eq("user_id", userId)
    .eq("updated_at", expectedUpdatedAt)
    .select("updated_at")
    .maybeSingle();

  if (error) throw error;
  if (data) return String(data.updated_at);

  const current = await loadRemoteSnapshot(userId);
  if (current && current.updatedAt !== expectedUpdatedAt) throw new SnapshotConflictError();
  throw new Error("Не удалось сохранить данные в облако. Проверьте права доступа к таблице user_app_state.");
}

export function getRemoteSyncEnabled(): boolean {
  return Boolean(getEnvValue("VITE_SUPABASE_URL") && getEnvValue("VITE_SUPABASE_ANON_KEY"));
}
