"use client";

import { useAuth } from "@clerk/nextjs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { useMemo } from "react";
import type { Database } from "./database.types";

export function useAuthenticatedSupabaseClient(): SupabaseClient<Database> {
  const { getToken } = useAuth();
  return useMemo(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url) throw new Error("Missing required environment variable NEXT_PUBLIC_SUPABASE_URL");
    if (!key) throw new Error("Missing required environment variable NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    return createClient<Database>(url, key, {
      accessToken: async () => {
        const token = await getToken();
        if (!token) throw new Error("Clerk did not issue a session token for Supabase Realtime");
        return token;
      },
    });
  }, [getToken]);
}
