"use client";

import { useEffect } from "react";
import { setMe } from "@/lib/me-store";
import { useMe } from "@/lib/use-my-record";

/**
 * Rendered only for signed-in staff. Whatever student this browser remembers
 * is then her student side, so it is marked as such and its front-door cookie
 * dropped — see `Me.staffSide`. In one place, because several screens (quizzes,
 * homework, «أنا كطالبة») can store that student.
 */
export function StaffSideGuard({ academySlug }: { academySlug: string }) {
  const { key, me } = useMe(academySlug);

  useEffect(() => {
    if (me && !me.staffSide) setMe(key, { ...me, staffSide: true });
  }, [key, me]);

  return null;
}
