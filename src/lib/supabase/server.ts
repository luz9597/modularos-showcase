import "server-only";

import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";

import { supabaseEnv } from "./env";

/**
 * Supabase client for Server Components and Server Functions, acting as the signed-in
 * visitor (publishable key + the visitor's JWT from cookies). Create one per request.
 *
 * Reading cookies is request data: under cacheComponents every caller must sit inside
 * a <Suspense> boundary or run in a Server Function.
 */
export async function createClient() {
  const { url, key } = supabaseEnv();
  const cookieStore = await cookies();
  // supabase-js reads the clock (token expiry). Mark the IO so the read never lands in
  // a prerendered shell; at request time this resolves immediately.
  await io();
  return createServerClient(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot set cookies. The proxy refreshes the session on
          // every request, so a write skipped here is not lost.
        }
      },
    },
  });
}
