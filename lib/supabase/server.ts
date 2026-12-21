import { auth } from "@clerk/nextjs/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

export async function createSupabaseServerClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url) throw new Error("Missing required environment variable NEXT_PUBLIC_SUPABASE_URL");
  if (!key) throw new Error("Missing required environment variable NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");

  const { getToken, userId } = await auth();
  if (!userId) throw new Error("A signed-in Clerk session is required for Supabase access");

  return createClient<Database>(url, key, {
    accessToken: async () => {
      const token = await getToken();
      if (!token) throw new Error("Clerk did not issue a session token for Supabase access");
      return token;
    },
  });
}
