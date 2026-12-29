"use client";

import { useTranslations } from "next-intl";
import { SESSION_UNAVAILABLE } from "@/lib/auth/session-unavailable";

/**
 * Above the academy layout on purpose: that layout is what looks up who is
 * signed in, and a layout's error is caught by the segment above it.
 */
export default function ErrorScreen({ error }: { error: Error & { digest?: string } }) {
  const t = useTranslations("errors");
  const session = error.digest === SESSION_UNAVAILABLE;

  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-16">
      <div className="card text-center">
        <h1 className="font-display text-2xl font-bold">
          {t(session ? "sessionTitle" : "genericTitle")}
        </h1>
        <p className="mt-2 text-muted-foreground">
          {t(session ? "sessionBody" : "genericBody")}
        </p>
        <button type="button" onClick={() => window.location.reload()} className="btn-primary mt-4">
          {t("retry")}
        </button>
      </div>
    </main>
  );
}
