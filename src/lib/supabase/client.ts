"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export type Client = SupabaseClient<Database>;

let cached: Client | null = null;

/**
 * Single shared browser client.
 *
 * Deliberately a singleton: Realtime channels are attached to the client, and
 * a second instance would open a second websocket and double every event.
 */
export function supabase(): Client {
  if (cached) return cached;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // Supabase renamed the browser-side key: newer projects issue a
  // "publishable key" (sb_publishable_…), older ones an "anon key". Both are
  // safe to ship to the client and both work here, so accept either.
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL, or both " +
        "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and NEXT_PUBLIC_SUPABASE_ANON_KEY. " +
        "Copy .env.local.example to .env.local and fill them in.",
    );
  }

  cached = createBrowserClient<Database>(url, key);
  return cached;
}

/**
 * Anonymous sign-in, idempotent.
 *
 * Identity is a nickname and an avatar, so there is nothing to log in with —
 * but RLS needs a real `auth.uid()`, and the session persisting in
 * localStorage is also what lets a refreshed or backgrounded phone rejoin its
 * own seat instead of a new one.
 */
export async function ensureSession(): Promise<string> {
  const sb = supabase();

  const { data } = await sb.auth.getSession();
  if (data.session?.user) return data.session.user.id;

  const { data: signed, error } = await sb.auth.signInAnonymously();
  if (error || !signed.user) {
    throw new Error(
      error?.message ??
        "Could not start a session. Is anonymous sign-in enabled in Supabase?",
    );
  }
  return signed.user.id;
}

/** Turns a Postgres RAISE into something worth showing a player. */
export function errorMessage(error: unknown): string {
  if (!error) return "Something went wrong";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  const e = error as { message?: string; hint?: string; details?: string };
  return e.message ?? e.details ?? e.hint ?? "Something went wrong";
}
