import { canSupervise, isAdminRole } from "./roles";
import { cache } from "react";
import { notFound } from "next/navigation";
import { redirect } from "next/navigation";
import { getLocale } from "next-intl/server";
import { SESSION_UNAVAILABLE } from "./session-unavailable";
import type { Teacher } from "@/lib/database.types";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

/**
 * Authorization lives here rather than in a layout. A layout does not re-render
 * on every navigation and does not stop nested segments from rendering, so a
 * check placed there would not actually protect anything — pages and server
 * actions call these helpers directly instead.
 *
 * The module is server-only by construction: it reaches Supabase through
 * `@/lib/supabase/server`, which reads `next/headers`.
 */

export type TeacherSession = {
  userId: string;
  email: string | null;
  /**
   * `null` when the signed-in auth user has no `teachers` row. The very first
   * admin has to be linked by hand — `teachers_admin_insert` requires an
   * existing admin — so real deployments do pass through this state. See
   * `supabase/seed/first-admin.sql`.
   */
  teacher: Teacher | null;
};

/**
 * Thrown when we could not find out who is signed in — which is not the same
 * as nobody being signed in. Treating the two alike showed a معلمة the
 * student's pages whenever one lookup failed.
 *
 * The digest survives to the error screen; the message does not.
 */
export class SessionUnavailableError extends Error {
  digest = SESSION_UNAVAILABLE;

  constructor(cause: unknown) {
    super("could not verify the staff session", { cause });
    this.name = "SessionUnavailableError";
  }
}

/** Waits between tries: a dropped connection is usually back at once. */
const RETRY_DELAYS_MS = [200, 600];

/** A 4xx is an answer ("this session is over"); anything else is no answer. */
function isDefinitive(status: number | undefined) {
  return status !== undefined && status >= 400 && status < 500 && status !== 429;
}

async function loadTeacherSession(retry: boolean): Promise<TeacherSession | null> {
  // A new client per try: auth-js remembers a failed refresh for a while.
  const supabase = await createClient({ fresh: retry });
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError && !isDefinitive(userError.status)) throw userError;
  if (!user) return null;

  // RLS (`teachers_select_self_or_admin`) already limits this to the caller's
  // own row, so no extra filtering is needed beyond the join key.
  const { data, error } = await supabase
    .from("teachers")
    .select("*")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  if (error) throw error;

  return {
    userId: user.id,
    email: user.email ?? null,
    teacher: data ?? null,
  };
}

/**
 * `cache()` memoizes the lookup for the duration of one render pass, so a page
 * and the components it renders share a single round trip.
 */
export const getTeacherSession = cache(
  async (): Promise<TeacherSession | null> => {
    if (!isSupabaseConfigured()) return null;

    for (let attempt = 0; ; attempt++) {
      try {
        return await loadTeacherSession(attempt > 0);
      } catch (error) {
        if (attempt >= RETRY_DELAYS_MS.length) {
          console.error("staff session lookup failed", error);
          throw new SessionUnavailableError(error);
        }
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
      }
    }
  },
);

/**
 * The same lookup for server actions. An action already answers "not allowed"
 * to a missing session and keeps the form on screen; throwing there would
 * swap the page for the error screen and lose what was typed.
 */
export async function getActionSession(): Promise<TeacherSession | null> {
  try {
    return await getTeacherSession();
  } catch (error) {
    if (error instanceof SessionUnavailableError) return null;
    throw error;
  }
}

/**
 * Guarantees a signed-in auth user, nothing more. Callers decide how to present
 * an unlinked or deactivated teacher, since both are recoverable states that
 * deserve an explanation rather than a redirect loop.
 *
 * @param next Path to return to after signing in. Must be locale-free.
 */
export async function requireTeacherSession(
  next?: string,
): Promise<TeacherSession> {
  const session = await getTeacherSession();
  if (session) return session;

  const locale = await getLocale();
  // `redirect` throws; returning it is what tells TypeScript so.
  const loginPath = `/${locale}/sohbah/login${next ? `?next=${encodeURIComponent(next)}` : ""}`;
  return redirect(loginPath);
}

/** A teacher who may actually act: linked to an auth user and not deactivated. */
export function isActiveTeacher(
  session: TeacherSession | null,
): session is TeacherSession & { teacher: Teacher } {
  return Boolean(session?.teacher?.is_active);
}

/** An active teacher whose role is `admin`. */
export function isAdmin(
  session: TeacherSession | null,
): session is TeacherSession & { teacher: Teacher } {
  return isActiveTeacher(session) && isAdminRole(session.teacher);
}

/**
 * Guard for screens that only *read*. Any approved person — معلمة or مشرفة —
 * may look at the admin area; the controls that change something are gated
 * separately with `isAdmin()`, and every server action re-checks for itself.
 *
 * This is deliberately a single tier for now. When the real per-role
 * permissions are defined, this is the seam they belong in.
 *
 * @param next Path to return to after signing in. Must be locale-free.
 */
export async function requireStaffSession(
  next?: string,
): Promise<TeacherSession & { teacher: Teacher }> {
  const session = await requireTeacherSession(next);
  if (isActiveTeacher(session)) return session;
  notFound();
}

/**
 * Guard for screens and actions that *change* something. A signed-in non-admin
 * gets a 404 rather than a "forbidden" page.
 *
 * @param next Path to return to after signing in. Must be locale-free.
 */
export async function requireAdminSession(
  next?: string,
): Promise<TeacherSession & { teacher: Teacher }> {
  const session = await requireTeacherSession(next);
  if (isAdmin(session)) return session;
  notFound();
}

/**
 * Guard for what a مشرفة may change as well as an admin — the weekly
 * timetable, for one. A معلمة gets a 404, exactly as a non-admin does above.
 *
 * Mirrors `can_supervise()` in the database, which is what actually enforces
 * it; this decides what to render and fails early.
 */
export async function requireSupervisorSession(
  next?: string,
): Promise<TeacherSession & { teacher: Teacher }> {
  const session = await requireTeacherSession(next);
  if (isActiveTeacher(session) && canSupervise(session.teacher)) return session;
  notFound();
}
