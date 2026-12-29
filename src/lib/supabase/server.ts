import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { Database } from "@/lib/database.types";
import { supabasePublishableKey, supabaseUrl } from "./config";

/**
 * Server client for Server Components, Route Handlers and Server Actions.
 * Never import the service role key here — the MVP does not need it.
 *
 * `fresh` is for retries. Next answers a repeated GET within one render from
 * memory, failures included, so a retry would get the same failure back
 * without asking; a request that carries a signal is always sent.
 */
export async function createClient({ fresh = false }: { fresh?: boolean } = {}) {
  const cookieStore = await cookies();

  return createServerClient<Database>(supabaseUrl, supabasePublishableKey, {
    ...(fresh && { global: { fetch: fetchFresh } }),
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Called from a Server Component: middleware already refreshed the
          // session cookie, so this can be ignored.
        }
      },
    },
  });
}

const fetchFresh: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: init?.signal ?? new AbortController().signal });
